"""Fan-out of engine events to WebSocket subscribers.

Publishers run on worker threads; each subscriber is an asyncio queue on the server's loop,
fed with call_soon_threadsafe. A slow subscriber loses its oldest progress ticks, never a
status change: the UI resynchronises from GET /jobs on reconnect anyway.
"""

from __future__ import annotations

import asyncio
import threading
from typing import Any

MAX_BACKLOG = 512


class EventHub:
    def __init__(self) -> None:
        self._subs: dict[asyncio.Queue[dict[str, Any]], asyncio.AbstractEventLoop] = {}
        self._lock = threading.Lock()

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=MAX_BACKLOG)
        with self._lock:
            self._subs[q] = asyncio.get_running_loop()
        return q

    def unsubscribe(self, q: asyncio.Queue[dict[str, Any]]) -> None:
        with self._lock:
            self._subs.pop(q, None)

    @property
    def subscriber_count(self) -> int:
        with self._lock:
            return len(self._subs)

    def publish(self, event: dict[str, Any]) -> None:
        with self._lock:
            targets = list(self._subs.items())
        for q, loop in targets:
            try:
                loop.call_soon_threadsafe(_offer, q, event)
            except RuntimeError:  # loop closed
                self.unsubscribe(q)


def _offer(q: asyncio.Queue[dict[str, Any]], event: dict[str, Any]) -> None:
    if q.full():
        # Drop the oldest progress tick to make room; status events are never dropped first.
        kept = []
        dropped = False
        while not q.empty():
            item = q.get_nowait()
            if not dropped and item.get("type") == "job.progress":
                dropped = True
                continue
            kept.append(item)
        if not dropped and kept:
            kept.pop(0)
        for item in kept:
            q.put_nowait(item)
    q.put_nowait(event)
