"""Riconoscimento vocale offline con faster-whisper (gira sulla CPU, la voce non lascia il PC)."""
from __future__ import annotations

import io
import threading
from typing import Any

_model = None
_model_lock = threading.Lock()
_load_error: str | None = None


def available() -> bool:
    try:
        import faster_whisper  # noqa: F401
        return True
    except ImportError:
        return False


def load_error() -> str | None:
    return _load_error


def _get_model(size: str):
    global _model, _load_error
    with _model_lock:
        if _model is None:
            try:
                from faster_whisper import WhisperModel
                _model = WhisperModel(size, device="cpu", compute_type="int8")
                _load_error = None
            except Exception as exc:  # noqa: BLE001
                _load_error = f"{type(exc).__name__}: {exc}"
                raise
        return _model


def preload(size: str) -> None:
    """Carica il modello in background all'avvio, così il primo comando vocale è veloce."""
    def _go():
        try:
            _get_model(size)
        except Exception:  # noqa: BLE001
            pass
    threading.Thread(target=_go, daemon=True).start()


def transcribe(audio: Any, size: str = "small", language: str = "it") -> str:
    """`audio` può essere bytes (webm/ogg/wav registrati dal browser) oppure un array numpy float32 a 16 kHz."""
    model = _get_model(size)
    if isinstance(audio, (bytes, bytearray)):
        audio = io.BytesIO(audio)
    segments, _info = model.transcribe(audio, language=language, vad_filter=True, beam_size=5,
                                       condition_on_previous_text=False)
    return " ".join(seg.text.strip() for seg in segments).strip()
