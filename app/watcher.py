"""Sentinella del workspace: quando un file cambia (numeri, stato di un brand, contenuti, attività) avvisa la
dashboard, che si aggiorna da sola. Controllo leggero ogni 2 secondi, nessuna libreria esterna."""
from __future__ import annotations

import os
import threading
from pathlib import Path
from typing import Callable

SKIP_DIRS = {"elaborati", "media", "node_modules", "__pycache__"}


def signature(root: Path, max_depth: int = 6) -> tuple[int, int]:
    """(numero di file, modifica più recente): cambia se un file viene creato, modificato o cancellato."""
    count, newest = 0, 0
    stack = [(str(root), 0)]
    while stack:
        path, depth = stack.pop()
        try:
            with os.scandir(path) as it:
                for entry in it:
                    name = entry.name
                    if name.endswith(".tmp"):
                        continue
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            if depth < max_depth and name not in SKIP_DIRS and not (name.startswith(".") and name != ".claude"):
                                stack.append((entry.path, depth + 1))
                        else:
                            count += 1
                            m = entry.stat(follow_symlinks=False).st_mtime_ns
                            if m > newest:
                                newest = m
                    except OSError:
                        continue
        except OSError:
            continue
    return count, newest


class Watcher:
    def __init__(self, root: Path, publish: Callable[..., None], interval: float = 2.0):
        self.root, self.publish, self.interval = Path(root), publish, interval
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self.last = signature(self.root)

    def check(self) -> bool:
        sig = signature(self.root)
        if sig != self.last:
            self.last = sig
            self.publish("data_changed")
            return True
        return False

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, daemon=True, name="sentinella")
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _loop(self) -> None:
        while not self._stop.wait(self.interval):
            try:
                self.check()
            except Exception:  # noqa: BLE001 - la sentinella non deve mai fermare il programma
                pass
