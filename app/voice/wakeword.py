"""Parola di attivazione offline: ascolta il microfono con Vosk e, quando sente il nome, registra il comando
fino a una pausa, lo trascrive con Whisper e lo passa al cervello.

Gira in un thread dentro lo stesso programma: niente servizi separati che si spengono da soli.
"""
from __future__ import annotations

import difflib
import json
import queue
import threading
import time
import unicodedata
from collections import deque
from pathlib import Path
from typing import Callable

import numpy as np

SAMPLE_RATE = 16000
BLOCK = 4000  # 0,25 s


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    return "".join(ch if ch.isalnum() or ch == " " else " " for ch in text)


def contains_wake(text: str, names: list[str], threshold: float = 0.8) -> tuple[bool, str]:
    """Vero se nel testo compare il nome (anche storpiato leggermente). Restituisce anche il testo dopo il nome."""
    words = normalize(text).split()
    targets = [normalize(n).split() for n in names if n.strip()]
    for target in targets:
        size = len(target)
        for i in range(len(words) - size + 1):
            chunk = " ".join(words[i:i + size])
            joined = " ".join(target)
            # nomi corti (es. "Neo"): solo corrispondenza esatta, altrimenti scatterebbe su "no", "neon"...
            needed = 1.0 if len(joined) <= 4 else threshold
            if difflib.SequenceMatcher(None, chunk, joined).ratio() >= needed:
                return True, " ".join(words[i + size:])
    return False, ""


def available() -> bool:
    try:
        import sounddevice  # noqa: F401
        import vosk  # noqa: F401
        return True
    except (ImportError, OSError):
        return False


class WakeWordListener:
    def __init__(self, model_path: Path, names: list[str], on_status: Callable[[str, str], None],
                 on_command: Callable[[np.ndarray], str], silence_s: float = 1.4, max_s: float = 25):
        self.model_path = Path(model_path)
        self.names = names
        self.on_status = on_status       # (stato, messaggio)
        self.on_command = on_command     # riceve l'audio (float32 16 kHz), restituisce il testo inviato ("" = niente)
        self.silence_s = silence_s
        self.max_s = max_s
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()
        self.muted = threading.Event()   # attivo mentre l'assistente parla, per non sentirsi da solo
        self.state = "spento"

    @property
    def running(self) -> bool:
        return bool(self._thread and self._thread.is_alive())

    def start(self) -> None:
        if self.running:
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, daemon=True, name="parola-attivazione")
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _set(self, state: str, msg: str = "") -> None:
        self.state = state
        self.on_status(state, msg)

    def _loop(self) -> None:
        try:
            import sounddevice as sd
            import vosk
        except (ImportError, OSError) as exc:
            self._set("errore", f"Librerie voce mancanti: {exc}")
            return
        if not self.model_path.exists():
            self._set("errore", f"Modello Vosk non trovato in {self.model_path}. Esegui installa.bat.")
            return
        vosk.SetLogLevel(-1)
        try:
            model = vosk.Model(str(self.model_path))
        except Exception as exc:  # noqa: BLE001
            self._set("errore", f"Impossibile caricare il modello Vosk: {exc}")
            return

        audio_q: queue.Queue = queue.Queue()

        def callback(indata, _frames, _time, _status):
            audio_q.put(bytes(indata))

        while not self._stop.is_set():
            try:
                with sd.RawInputStream(samplerate=SAMPLE_RATE, blocksize=BLOCK, dtype="int16", channels=1,
                                       callback=callback):
                    self._set("in_ascolto", f"Dì \"{self.names[0]}\" per attivarmi")
                    self._listen(vosk.KaldiRecognizer(model, SAMPLE_RATE), audio_q)
            except Exception as exc:  # noqa: BLE001 - microfono scollegato ecc.: riprova tra poco
                self._set("errore", f"Microfono non disponibile: {exc}")
                for _ in range(50):
                    if self._stop.is_set():
                        break
                    time.sleep(0.1)
        self._set("spento")

    def _listen(self, rec, audio_q: queue.Queue) -> None:
        recent: deque = deque(maxlen=12)  # ultimi ~3 s: se dici nome e comando tutto d'un fiato non perdiamo niente
        while not self._stop.is_set():
            try:
                data = audio_q.get(timeout=0.5)
            except queue.Empty:
                continue
            recent.append(data)
            if self.muted.is_set():
                rec.Reset()
                continue
            if rec.AcceptWaveform(data):
                text = json.loads(rec.Result()).get("text", "")
            else:
                text = json.loads(rec.PartialResult()).get("partial", "")
            if not text:
                continue
            found, _after = contains_wake(text, self.names)
            if found:
                rec.Reset()
                self._set("comando", "Ti ascolto…")
                audio = self._record_command(audio_q, list(recent))
                recent.clear()
                rec.Reset()
                try:
                    sent = ""
                    if audio is not None:
                        self._set("trascrivo", "Trascrivo…")
                        sent = self.on_command(audio)
                    if not sent:
                        # ha sentito solo il nome: aspetta il comando
                        self._set("comando", "Dimmi pure…")
                        audio = self._record_command(audio_q)
                        if audio is not None:
                            self._set("trascrivo", "Trascrivo…")
                            self.on_command(audio)
                except Exception as exc:  # noqa: BLE001
                    self._set("errore", f"Errore nel comando vocale: {exc}")
                    time.sleep(1)
                self._set("in_ascolto", f"Dì \"{self.names[0]}\" per attivarmi")

    def _record_command(self, audio_q: queue.Queue, prebuffer: list[bytes] | None = None) -> np.ndarray | None:
        """Registra finché non c'è una pausa abbastanza lunga (o fino al tempo massimo)."""
        frames: list[np.ndarray] = [np.frombuffer(b, dtype=np.int16).astype(np.float32) / 32768.0
                                    for b in (prebuffer or [])]
        started = time.time()
        last_voice = time.time()
        heard_voice = bool(prebuffer)  # il nome (e forse il comando) è già nel pre-buffer
        noise_floor = None
        while not self._stop.is_set():
            try:
                data = audio_q.get(timeout=0.5)
            except queue.Empty:
                continue
            chunk = np.frombuffer(data, dtype=np.int16).astype(np.float32) / 32768.0
            frames.append(chunk)
            rms = float(np.sqrt(np.mean(chunk ** 2))) if chunk.size else 0.0
            noise_floor = rms if noise_floor is None else min(noise_floor * 1.02 + 1e-5, max(noise_floor, rms * 0.5))
            if rms > max(0.012, (noise_floor or 0) * 2.5):
                last_voice = time.time()
                heard_voice = True
            now = time.time()
            if heard_voice and now - last_voice > self.silence_s:
                break
            if not heard_voice and now - started > 6:
                return None  # ha sentito il nome ma poi niente
            if now - started > self.max_s:
                break
        if not frames:
            return None
        return np.concatenate(frames)
