"""Sintesi vocale con Edge TTS (voci neurali italiane gratuite). Se non è disponibile, la dashboard
usa la voce di Windows del browser come riserva."""
from __future__ import annotations

import re

MAX_CHARS = 900


def available() -> bool:
    try:
        import edge_tts  # noqa: F401
        return True
    except ImportError:
        return False


def clean_for_speech(text: str) -> str:
    """Toglie markdown, link ed emoji che suonerebbero male letti ad alta voce."""
    text = re.sub(r"```.*?```", " ", text, flags=re.S)
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"https?://\S+", " ", text)
    text = re.sub(r"^[#>\-\*\+\s]+", "", text, flags=re.M)
    text = re.sub(r"[*_~|#]", "", text)
    text = re.sub(r"[\U0001F000-\U0001FAFF☀-➿]", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > MAX_CHARS:
        cut = text[:MAX_CHARS]
        text = cut[: cut.rfind(".") + 1] or cut
    return text


async def synthesize(text: str, voice: str, rate: str = "+0%") -> bytes:
    import edge_tts

    text = clean_for_speech(text)
    if not text:
        return b""
    communicate = edge_tts.Communicate(text, voice, rate=rate)
    chunks = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio":
            chunks.append(chunk["data"])
    return b"".join(chunks)
