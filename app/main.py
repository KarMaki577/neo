"""Avvio: `python -m app.main` (lo fanno per te avvia.bat / avvia-silenzioso.vbs)."""
from __future__ import annotations

import argparse
import os
import socket
import sys
import threading
import time

import uvicorn

from .config import load_config
from .desktop import ensure_shortcuts_once, open_window
from .server import create_app


def port_in_use(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.5)
        return sock.connect_ex((host, port)) == 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Assistente AI per il business di prodotti digitali")
    parser.add_argument("--no-browser", action="store_true", help="non aprire il browser")
    args = parser.parse_args()

    cfg = load_config()
    if sys.stdout is None or sys.stderr is None:
        # avviato senza finestra (pythonw): scrivi i messaggi in un file di log
        log_dir = cfg.data_dir / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        log = open(log_dir / "server.log", "a", encoding="utf-8", buffering=1)  # noqa: SIM115
        sys.stdout = sys.stdout or log
        sys.stderr = sys.stderr or log
    host, port = cfg.server["host"], int(cfg.server["porta"])
    url = f"http://{host}:{port}"

    if port_in_use(host, port):
        # è già acceso: apri solo la dashboard invece di avviarne un secondo
        print(f"{cfg.nome} è già acceso su {url}")
        if not args.no_browser:
            open_window(url)
        return

    if os.name == "nt":
        # su Windows serve il loop "Proactor" per gestire bene i processi figli
        import asyncio
        asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())  # type: ignore[attr-defined]

    pid_file = cfg.data_dir / "server.pid"
    pid_file.parent.mkdir(parents=True, exist_ok=True)
    pid_file.write_text(str(os.getpid()), encoding="utf-8")

    if cfg.server.get("apri_browser_all_avvio", True) and not args.no_browser:
        def _open():
            for _ in range(40):
                if port_in_use(host, port):
                    break
                time.sleep(0.25)
            open_window(url)
        threading.Thread(target=_open, daemon=True).start()

    threading.Thread(target=ensure_shortcuts_once, args=(cfg.data_dir,), daemon=True).start()

    print(f"{cfg.nome} acceso su {url}  (chiudi con ferma.bat)")
    try:
        uvicorn.run(create_app(cfg), host=host, port=port, log_level="warning")
    finally:
        try:
            pid_file.unlink()
        except OSError:
            pass


if __name__ == "__main__":
    main()
