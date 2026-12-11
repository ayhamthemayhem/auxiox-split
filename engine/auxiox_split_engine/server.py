"""Runs the API with uvicorn and prints the readiness handshake the shell waits for."""

from __future__ import annotations

import logging
import os
import sys
import threading
import time

import uvicorn

from .api import create_app
from .runtime import Runtime

log = logging.getLogger("auxiox_split_engine")

READY_LINE = "AUXIOX_SPLIT_READY"


class _Server(uvicorn.Server):
    async def startup(self, sockets=None) -> None:  # noqa: ANN001
        await super().startup(sockets=sockets)
        if self.started:
            # The shell starts the UI's connection only after this exact line on stdout.
            print(READY_LINE, flush=True)


def _watch_parent(server: _Server) -> None:
    """Exit when stdin closes: the shell holds it open, so this fires if the shell dies."""
    try:
        while sys.stdin.buffer.read(1024):
            pass
    except (OSError, ValueError):
        pass
    log.info("parent went away; shutting down")
    server.should_exit = True
    time.sleep(4)
    os._exit(0)  # a stuck model call must not keep the process alive


def serve(runtime: Runtime, *, host: str, port: int, token: str, exit_with_parent: bool) -> int:
    app = create_app(runtime, token)
    config = uvicorn.Config(
        app,
        host=host,
        port=port,
        log_level="warning",
        access_log=False,
        lifespan="off",
        timeout_graceful_shutdown=2,
        ws_ping_interval=20,
    )
    server = _Server(config)
    runtime.start()
    if exit_with_parent:
        threading.Thread(target=_watch_parent, args=(server,), name="parent-watch", daemon=True).start()
    try:
        server.run()
    finally:
        runtime.stop()
    return 0
