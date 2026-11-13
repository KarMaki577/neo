"""Registro delle attività: ogni lavoro svolto da Neo (chat, voce, routine) finisce qui, una riga per esecuzione.
Serve al Cruscotto (linea del tempo, uso del motore) e resta su file: data/attivita.jsonl."""
from __future__ import annotations

import json
import threading
import time
from datetime import date, datetime
from pathlib import Path
from typing import Any

MAX_LINES = 600


class Activity:
    def __init__(self, data_dir: Path):
        self.path = Path(data_dir) / "attivita.jsonl"
        self._lock = threading.Lock()

    def record(self, **rec: Any) -> dict:
        rec = {"ts": time.time(), **rec}
        with self._lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.path, "a", encoding="utf-8") as fh:
                fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
        return rec

    def _read(self) -> list[dict]:
        try:
            lines = self.path.read_text(encoding="utf-8").splitlines()[-MAX_LINES:]
        except OSError:
            return []
        out = []
        for line in lines:
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                continue
        return out

    def recent(self, limit: int = 20, brand: str | None = None) -> list[dict]:
        rows = self._read()
        if brand:
            rows = [r for r in rows if r.get("brand") == brand]
        return rows[-limit:][::-1]

    def summary(self, today: date | None = None) -> dict:
        """Uso del motore oggi e negli ultimi 7 giorni."""
        today = today or date.today()
        rows = self._read()
        oggi = [r for r in rows if datetime.fromtimestamp(r.get("ts", 0)).date() == today]
        per_day: dict[str, int] = {}
        for r in rows:
            d = datetime.fromtimestamp(r.get("ts", 0)).date()
            if (today - d).days < 7:
                per_day[d.isoformat()] = per_day.get(d.isoformat(), 0) + 1
        return {
            "esecuzioni_oggi": len(oggi),
            "minuti_oggi": round(sum(float(r.get("durata_s") or 0) for r in oggi) / 60, 1),
            "errori_oggi": sum(1 for r in oggi if r.get("errore")),
            "file_oggi": sum(len(r.get("file") or []) for r in oggi),
            "settimana": per_day,
            "ultima": rows[-1] if rows else None,
        }
