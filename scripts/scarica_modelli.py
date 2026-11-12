"""Scarica una volta sola i modelli vocali offline:
- Vosk italiano (parola di attivazione, ~48 MB)
- Whisper (riconoscimento dei comandi, "small" ~480 MB / "base" ~150 MB)
"""
from __future__ import annotations

import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.config import load_config  # noqa: E402

VOSK_URL = "https://alphacephei.com/vosk/models/vosk-model-small-it-0.22.zip"


def progress(block, size, total):
    if total > 0:
        pct = min(100, block * size * 100 // total)
        print(f"\r  {pct:3d}%", end="", flush=True)


def scarica_vosk(dest: Path) -> None:
    if dest.exists():
        print(f"[ok] Modello Vosk gia' presente: {dest}")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    zip_path = dest.parent / "vosk.zip"
    print("[..] Scarico il modello Vosk italiano (parola di attivazione)...")
    urllib.request.urlretrieve(VOSK_URL, zip_path, progress)
    print()
    with zipfile.ZipFile(zip_path) as zf:
        zf.extractall(dest.parent)
    zip_path.unlink(missing_ok=True)
    print(f"[ok] Vosk pronto in {dest}")


def scarica_whisper(size: str) -> None:
    print(f"[..] Scarico il modello Whisper '{size}' (riconoscimento comandi). Puo' volerci qualche minuto...")
    from faster_whisper import WhisperModel

    WhisperModel(size, device="cpu", compute_type="int8")
    print("[ok] Whisper pronto")


def main() -> None:
    cfg = load_config()
    v = cfg.voce
    errori = 0
    try:
        scarica_vosk(cfg.root / v.get("modello_vosk", "models/vosk-model-small-it-0.22"))
    except Exception as exc:  # noqa: BLE001
        errori += 1
        print(f"[!!] Vosk non scaricato: {exc}\n     La parola di attivazione non funzionera' finche' non riesegui installa.bat.")
    try:
        scarica_whisper(v.get("modello_whisper", "small"))
    except Exception as exc:  # noqa: BLE001
        errori += 1
        print(f"[!!] Whisper non scaricato: {exc}\n     Verra' scaricato al primo comando vocale.")
    sys.exit(1 if errori == 2 else 0)


if __name__ == "__main__":
    main()
