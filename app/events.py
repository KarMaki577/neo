"""Bus di eventi: tutto quello che succede (risposte, voce, stato) arriva alla dashboard via SSE."""
from __future__ import annotations

import asyncio
import json
import threading
import time
from typing import Any


class EventBus:
    def __init__(self) -> None:
        self._subscribers: set[asyncio.Queue] = set()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._lock = threading.Lock()

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(maxsize=2000)
        with self._lock:
            self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue) -> None:
        with self._lock:
            self._subscribers.discard(queue)

    def _deliver(self, payload: dict) -> None:
        with self._lock:
            subs = list(self._subscribers)
        for queue in subs:
            try:
                queue.put_nowait(payload)
            except asyncio.QueueFull:
                pass  # client troppo lento: salta l'evento invece di bloccare tutto

    def publish(self, kind: str, **data: Any) -> None:
        """Sicuro da chiamare da qualsiasi thread."""
        payload = {"type": kind, "ts": time.time(), **data}
        loop = self._loop
        if loop is None:
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is loop:
            self._deliver(payload)
        else:
            loop.call_soon_threadsafe(self._deliver, payload)


def sse_format(payload: dict) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


bus = EventBus()
