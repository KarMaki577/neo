"""Server locale: dashboard, API e flusso eventi (SSE). Un solo processo per tutto."""
from __future__ import annotations

import asyncio
import contextlib
import json
import threading
from datetime import date
from pathlib import Path

from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, PlainTextResponse, Response, StreamingResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from . import __version__
from .activity import Activity
from .brain import Brain
from .config import Config, load_config
from .events import bus, sse_format
from .dashboard import build_dashboard, upsert_metrics
from . import estensioni
from .strix import FONTI as STRIX_FONTI, StrixRunner
from .desktop import create_shortcuts
from .network import build_network
from .routines import Routines, git_backup
from .watcher import Watcher
from . import crm as crm_mod
from . import ecommerce as ecom
from . import kpi as kpi_mod
from . import mondi
from .mondi import ECOMMERCE, is_hub
from .store import HUB, Store
from .voice import stt, tts
from .voice import wakeword as ww

WEB_DIR = Path(__file__).resolve().parent.parent / "web"


class AppState:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.store = Store(cfg)
        self.store.ensure_workspace()
        self.activity = Activity(cfg.data_dir)
        self.brain = Brain(cfg, self.store, bus.publish, activity=self.activity)
        self.routines = Routines(cfg, self.store, self.brain, bus.publish)
        self.watcher = Watcher(self.store.ws, bus.publish)
        self.listener: ww.WakeWordListener | None = None
        self.voice_state = {"stato": "spento", "messaggio": ""}
        prefs = self._read_prefs()
        # dopo un aggiornamento del programma le skill e il manuale si allineano da soli (le vecchie versioni restano in data/)
        if prefs.get("versione") != __version__:
            if prefs.get("versione") or (self.cfg.data_dir / "chat").exists() and any((self.cfg.data_dir / "chat").iterdir()):
                try:
                    self.store.update_skills(backup_tag=str(prefs.get("versione") or "prima"))
                except OSError:
                    pass
            self.save_prefs(versione=__version__)
        self.active_brand = prefs.get("brand_attivo") or HUB
        try:
            self.store.brand_dir(self.active_brand)
        except ValueError:
            self.active_brand = HUB
        if not is_hub(self.active_brand) and not (self.store.brand_dir(self.active_brand) / "stato.yaml").exists():
            self.active_brand = HUB
        self.mondo = self.store.tipo_of(self.active_brand)
        self.strix = StrixRunner(cfg, self.store, bus.publish, self._read_prefs, self.save_prefs, self.routines.enqueue)
        self.apply_extensions()

    def apply_extensions(self) -> None:
        """Dice al cervello quali plugin di Claude Code usare dentro Neo (scelte nelle impostazioni)."""
        st = estensioni.states(self._read_prefs())
        try:
            self.brain.settings_file = estensioni.write_settings(self.cfg, st)
        except OSError:
            self.brain.settings_file = None
        self.brain.extra_tools = estensioni.extra_tools(st)

    # preferenze dell'interfaccia (brand attivo, ultimo brief)
    def _prefs_path(self) -> Path:
        return self.cfg.data_dir / "preferenze.json"

    def _read_prefs(self) -> dict:
        try:
            return json.loads(self._prefs_path().read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError):
            return {}

    def save_prefs(self, **changes) -> None:
        prefs = self._read_prefs()
        prefs.update(changes)
        self._prefs_path().parent.mkdir(parents=True, exist_ok=True)
        self._prefs_path().write_text(json.dumps(prefs, ensure_ascii=False, indent=2), encoding="utf-8")

    # ------------------------------------------------------------- voce
    def on_voice_status(self, stato: str, messaggio: str = "") -> None:
        self.voice_state = {"stato": stato, "messaggio": messaggio}
        bus.publish("voice_status", stato=stato, messaggio=messaggio)

    def on_voice_command(self, audio) -> str:
        v = self.cfg.voce
        text = stt.transcribe(audio, v.get("modello_whisper", "small"), v.get("lingua", "it"))
        found, after = ww.contains_wake(text, self.cfg.parole_attivazione())
        command = after.strip() if found else text.strip()
        if found and not command:
            return ""
        if not command:
            bus.publish("voice_heard", text="", note="Non ho capito, ripeti pure.")
            return "-"
        bus.publish("voice_heard", text=command, brand=self.active_brand)
        try:
            self.brain.start(self.active_brand, command, via="voce")
        except RuntimeError as exc:
            bus.publish("notice", level="warn", text=str(exc))
        return command

    def start_listener(self) -> str:
        if not ww.available():
            return "Librerie per la parola di attivazione non installate (esegui installa.bat)."
        if not stt.available():
            return "faster-whisper non installato (esegui installa.bat)."
        if self.listener is None:
            v = self.cfg.voce
            self.listener = ww.WakeWordListener(
                model_path=self.cfg.root / v.get("modello_vosk", ""),
                names=self.cfg.parole_attivazione(),
                on_status=self.on_voice_status,
                on_command=self.on_voice_command,
                silence_s=float(v.get("silenzio_fine_comando", 1.4)),
                max_s=float(v.get("durata_massima_comando", 25)),
            )
        self.listener.start()
        return ""

    def stop_listener(self) -> None:
        if self.listener:
            self.listener.stop()

    def set_active(self, slug: str) -> None:
        """Brand attivo; il mondo segue il brand e ogni mondo ricorda l'ultimo brand aperto."""
        self.active_brand = slug
        self.mondo = self.store.tipo_of(slug)
        per = dict(self._read_prefs().get("brand_per_mondo") or {})
        per[self.mondo] = slug
        self.save_prefs(brand_attivo=slug, brand_per_mondo=per)

    def set_mondo(self, mid: str) -> str:
        if mid not in mondi.MONDI:
            raise ValueError("Mondo sconosciuto")
        last = (self._read_prefs().get("brand_per_mondo") or {}).get(mid)
        slug = mondi.hub_of(mid)
        if last and not is_hub(last):
            try:
                if (self.store.brand_dir(last) / "stato.yaml").exists() and self.store.tipo_of(last) == mid:
                    slug = last
            except ValueError:
                pass
        self.set_active(slug)
        return slug

    def snapshot(self) -> dict:
        brands = self.store.list_brands()
        return {
            "versione": __version__,
            "nome": self.cfg.nome,
            "utente": self.cfg.utente,
            "brand_attivo": self.active_brand,
            "mondo": self.mondo,
            "mondi": mondi.public(),
            "brands": brands,
            "fasi": self.cfg.fasi,
            "task": self.store.all_tasks(),
            "cervello": {"pronto": self.brain.ready, "percorso": self.brain.claude, "modalita": self.brain.mode,
                          "occupato": self.brain.busy_brands()},
            "voce": {
                "stt": stt.available(), "tts": tts.available(), "attivazione_disponibile": ww.available(),
                "attivazione_accesa": bool(self.listener and self.listener.running),
                "stato": self.voice_state, "leggi_risposte": bool(self.cfg.voce.get("leggi_risposte_ad_alta_voce")),
                "parole": self.cfg.parole_attivazione(),
            },
            "workspace": str(self.store.ws),
            "coda": self.routines.pending(),
            "strix": {"in_corso": self.strix.run},
            "routine_attive": sum(1 for r in self.routines.items if r.get("attiva")),
        }

    # ------------------------------------------------------------- inbox dei numeri
    INBOX_EXT = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".csv", ".txt", ".pdf", ".json")

    def inbox_dir(self, slug: str) -> Path:
        return self.store.brand_dir(slug) / "09-crescita" / "inbox"

    def save_inbox_file(self, slug: str, name: str, content: bytes) -> str:
        import re
        import time
        if is_hub(slug):
            raise ValueError("Scegli prima un brand: i numeri appartengono a un brand.")
        safe = re.sub(r"[^A-Za-z0-9._-]+", "-", Path(name or "file").name).strip("-.") or "file"
        if not safe.lower().endswith(self.INBOX_EXT):
            raise ValueError("Formato non supportato. Usa uno screenshot (png, jpg), un PDF o un CSV.")
        if len(content) > 15_000_000:
            raise ValueError("File troppo grande (massimo 15 MB).")
        folder = self.inbox_dir(slug)
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / f"{time.strftime('%Y%m%d-%H%M%S')}-{safe}"
        target.write_bytes(content)
        self.queue_inbox(slug)
        return target.name

    def queue_inbox(self, slug: str) -> None:
        """Mette in coda la lettura dei file: Neo li apre (anche le immagini), estrae i numeri e aggiorna i CSV."""
        taken: list[Path] = []

        def prompt() -> str:
            folder = self.inbox_dir(slug)
            taken[:] = sorted(p for p in folder.iterdir() if p.is_file()) if folder.is_dir() else []
            if not taken:
                return ""
            names = ", ".join(p.name for p in taken)
            base = f"brands/{slug}/09-crescita"
            if self.store.tipo_of(slug) == ECOMMERCE:
                cols = ",".join(["data"] + [c["id"] for c in mondi.mondo(ECOMMERCE)["colonne"]] + ["nota"])
                return (
                    f"Ci sono nuovi file da leggere in {base}/inbox/: {names}. Sono screenshot o esportazioni dello store "
                    "(Shopify, Gestione inserzioni Meta, TikTok Ads, corrieri). Aprili uno per uno con Read (anche le immagini), "
                    f"estrai i numeri e il giorno o il periodo a cui si riferiscono e aggiorna {base}/metriche.csv: una riga per giorno, "
                    f"intestazione esatta `{cols}`, data AAAA-MM-GG; se il giorno esiste già aggiorna quella riga senza duplicarla. "
                    "Se un file riporta solo il totale di un periodo scrivilo sull'ultimo giorno con `nota` = 'totale N giorni'. "
                    "Se è un export di ordini, aggiungi gli ordini nuovi a brands/" + slug + "/07-spedizioni/ordini.json seguendo il "
                    "formato descritto nel manuale. Non stimare e non inventare: ciò che non si legge resta vuoto. Alla fine elenca "
                    "in breve cosa hai registrato e cosa non era leggibile."
                )
            return (
                f"Ci sono nuovi file da leggere in {base}/inbox/: {names}. Sono screenshot o esportazioni con i numeri "
                "dell'account o delle vendite. Aprili uno per uno con Read (anche le immagini), estrai i numeri e il giorno o "
                f"il periodo a cui si riferiscono. Poi aggiorna {base}/metriche.csv: una riga per giorno, intestazione esatta "
                "`data,reach,views,commenti_keyword,follow,iscritti,vendite,ricavi,nota`, data nel formato AAAA-MM-GG; se il "
                "giorno esiste già aggiorna quella riga senza duplicarla. Se un file riporta solo il totale di un periodo "
                "(es. ultimi 7 giorni), scrivilo sull'ultimo giorno del periodo con `nota` = 'totale N giorni', a meno che "
                "per quei giorni esistano già righe giornaliere dello stesso dato. Se ci sono risultati dei singoli post, "
                f"aggiungili a {base}/contenuti.csv (`data,formato,hook,reach,views,salvataggi,condivisioni,"
                "commenti_keyword,vendite`). Non stimare e non inventare: ciò che non si legge resta vuoto. Alla fine "
                "elenca in breve cosa hai registrato e cosa non era leggibile."
            )

        def done(result: dict) -> None:
            if result.get("error") or result.get("cancelled"):
                return
            dest = self.inbox_dir(slug) / "elaborati"
            dest.mkdir(parents=True, exist_ok=True)
            for p in taken:
                try:
                    p.replace(dest / p.name)
                except OSError:
                    pass
            bus.publish("data_changed")

        self.routines.enqueue({"tipo": "inbox", "brand": slug, "chiave": f"inbox:{slug}", "nome": "Lettura dei numeri",
                               "via": "inbox", "modalita": "guidato", "prompt": prompt, "on_done": done})


def _err(msg: str, code: int = 400) -> JSONResponse:
    return JSONResponse({"errore": msg}, status_code=code)


def create_app(cfg: Config | None = None) -> Starlette:
    cfg = cfg or load_config()
    state = AppState(cfg)

    async def index(_request: Request):
        # versione nei link a js/css: dopo un aggiornamento il browser non usa i file vecchi in cache
        import re as _re
        html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
        html = _re.sub(r'(/static/[\w.-]+\.(?:js|css))"', rf'\1?v={__version__}"', html)
        return Response(html, media_type="text/html", headers={"Cache-Control": "no-cache"})

    async def api_state(_request: Request):
        return JSONResponse(state.snapshot())

    async def api_events(request: Request):
        queue = bus.subscribe()

        async def stream():
            try:
                yield sse_format({"type": "hello", "nome": cfg.nome, "versione": __version__})
                while True:
                    if await request.is_disconnected():
                        break
                    try:
                        payload = await asyncio.wait_for(queue.get(), timeout=15)
                        yield sse_format(payload)
                    except asyncio.TimeoutError:
                        yield ": ping\n\n"
            finally:
                bus.unsubscribe(queue)

        return StreamingResponse(stream(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    async def api_chat(request: Request):
        body = await request.json()
        text = str(body.get("testo") or "").strip()
        brand = body.get("brand") or state.active_brand
        via = "voce" if body.get("via") == "voce" else "testo"
        mode = body.get("modalita") if body.get("modalita") in ("guidato", "autonomo") else None
        if not text:
            return _err("Messaggio vuoto")
        try:
            state.store.brand_dir(brand)
            run_id = state.brain.start(brand, text, via=via, mode=mode)
        except (ValueError, RuntimeError) as exc:
            return _err(str(exc), 409)
        return JSONResponse({"run_id": run_id})

    async def api_stop(request: Request):
        body = await request.json()
        ok = state.brain.stop(run_id=body.get("run_id"), brand=body.get("brand"))
        return JSONResponse({"fermato": ok})

    async def api_history(request: Request):
        brand = request.query_params.get("brand") or state.active_brand
        try:
            state.store.brand_dir(brand)
        except ValueError as exc:
            return _err(str(exc))
        return JSONResponse({"brand": brand, "messaggi": state.store.history(brand)})

    async def api_new_session(request: Request):
        body = await request.json()
        brand = body.get("brand") or state.active_brand
        state.store.set_session(brand, None)
        state.store.append_chat(brand, "sistema", "Nuova conversazione: il contesto precedente resta nei file del brand.")
        bus.publish("state_changed", brand=brand)
        return JSONResponse({"ok": True})

    async def api_brands(request: Request):
        if request.method == "GET":
            return JSONResponse(state.store.list_brands())
        body = await request.json()
        tipo = body.get("tipo") if body.get("tipo") in mondi.MONDI else state.mondo
        try:
            info = await asyncio.to_thread(state.store.create_brand, str(body.get("nome") or ""), tipo)
        except ValueError as exc:
            return _err(str(exc))
        state.set_active(info["slug"])
        bus.publish("state_changed", brand=info["slug"])
        return JSONResponse(info)

    async def api_active(request: Request):
        body = await request.json()
        brand = body.get("brand") or mondi.hub_of(state.mondo)
        try:
            state.store.brand_dir(brand)
        except ValueError as exc:
            return _err(str(exc))
        state.set_active(brand)
        bus.publish("state_changed", brand=brand)
        return JSONResponse({"brand_attivo": brand, "mondo": state.mondo})

    async def api_world(request: Request):
        body = await request.json()
        try:
            slug = state.set_mondo(str(body.get("mondo") or ""))
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("state_changed", brand=slug)
        return JSONResponse({"brand_attivo": slug, "mondo": state.mondo})

    async def api_mode(request: Request):
        body = await request.json()
        if body.get("modalita") not in ("guidato", "autonomo"):
            return _err("Modalità non valida")
        state.brain.mode = body["modalita"]
        bus.publish("state_changed")
        return JSONResponse({"modalita": state.brain.mode})

    async def api_tasks(request: Request):
        if request.method == "GET":
            return JSONResponse(state.store.all_tasks())
        body = await request.json()
        brand = body.get("brand") or state.active_brand
        try:
            task = state.store.add_task(brand, str(body.get("testo") or ""), str(body.get("scadenza") or ""))
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("state_changed", brand=brand)
        return JSONResponse(task)

    async def api_task_item(request: Request):
        brand, task_id = request.path_params["brand"], request.path_params["task_id"]
        try:
            state.store.brand_dir(brand)
        except ValueError as exc:
            return _err(str(exc))
        if request.method == "DELETE":
            ok = state.store.delete_task(brand, task_id)
        else:
            body = await request.json()
            ok = state.store.update_task(brand, task_id, **{k: v for k, v in body.items() if k in ("testo", "fatto", "scadenza")})
        bus.publish("state_changed", brand=brand)
        return JSONResponse({"ok": bool(ok)})

    async def api_files(request: Request):
        brand = request.query_params.get("brand") or state.active_brand
        try:
            return JSONResponse(state.store.list_files(brand))
        except ValueError as exc:
            return _err(str(exc))

    async def api_file(request: Request):
        rel = request.query_params.get("percorso") or ""
        try:
            path = state.store.safe_path(rel)
        except ValueError as exc:
            return _err(str(exc), 403)
        if not path.is_file():
            return _err("File non trovato", 404)
        if path.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".mp3"):
            return FileResponse(path)
        if path.stat().st_size > 2_000_000:
            return _err("File troppo grande per l'anteprima", 413)
        return PlainTextResponse(path.read_text(encoding="utf-8", errors="replace"))

    async def api_open_folder(request: Request):
        """Apre la cartella del brand in Esplora file (solo Windows)."""
        body = await request.json()
        try:
            folder = state.store.brand_dir(body.get("brand") or state.active_brand)
        except ValueError as exc:
            return _err(str(exc))
        import os
        if hasattr(os, "startfile"):
            os.startfile(str(folder))  # type: ignore[attr-defined]
            return JSONResponse({"ok": True})
        return JSONResponse({"ok": False, "cartella": str(folder)})

    async def api_stt(request: Request):
        if not stt.available():
            return _err("Riconoscimento vocale non installato: esegui installa.bat", 503)
        audio = await request.body()
        if len(audio) < 1000:
            return _err("Registrazione troppo corta")
        v = cfg.voce
        try:
            text = await asyncio.to_thread(stt.transcribe, audio, v.get("modello_whisper", "small"), v.get("lingua", "it"))
        except Exception as exc:  # noqa: BLE001
            return _err(f"Errore nel riconoscimento: {exc}", 500)
        return JSONResponse({"testo": text})

    async def api_tts(request: Request):
        body = await request.json()
        text = str(body.get("testo") or "")
        if not tts.available():
            return Response(status_code=204)
        try:
            audio = await tts.synthesize(text, cfg.voce.get("voce_tts", "it-IT-DiegoNeural"),
                                         cfg.voce.get("velocita_tts", "+0%"))
        except Exception:  # noqa: BLE001 - offline o servizio non raggiungibile: il browser userà la sua voce
            return Response(status_code=204)
        if not audio:
            return Response(status_code=204)
        return Response(audio, media_type="audio/mpeg")

    async def api_voice(request: Request):
        body = await request.json()
        action = body.get("azione")
        if action == "accendi":
            msg = await asyncio.to_thread(state.start_listener)
            if msg:
                return _err(msg, 503)
        elif action == "spegni":
            state.stop_listener()
        elif action == "parlo":
            if state.listener:
                state.listener.muted.set()
        elif action == "ho_finito":
            if state.listener:
                state.listener.muted.clear()
        return JSONResponse({"ok": True})

    async def api_brief(_request: Request):
        m = mondi.mondo(state.mondo)
        try:
            run_id = state.brain.start(m["hub"], f"Usa la skill '{m['skill_brief']}' e preparami il brief del giorno per tutti i brand "
                                       f"del mondo {m['nome']}.", via="testo")
        except RuntimeError as exc:
            return _err(str(exc), 409)
        state.save_prefs(ultimo_brief=date.today().isoformat())
        return JSONResponse({"run_id": run_id})

    async def api_network(_request: Request):
        data = await asyncio.to_thread(build_network, cfg, state.store, state.brain.ready, state.routines.list(),
                                       prefs=state._read_prefs(), mondo=state.mondo)
        return JSONResponse(data)

    async def api_dashboard(request: Request):
        brand = request.query_params.get("brand") or state.active_brand
        try:
            data = await asyncio.to_thread(build_dashboard, state.store, brand, state.activity)
        except ValueError as exc:
            return _err(str(exc))
        data["coda"] = state.routines.pending()
        data["routine"] = [{"id": r["id"], "nome": r["nome"], "prossima": r["prossima"], "attiva": r.get("attiva"), "esito": r.get("esito", "")}
                           for r in state.routines.list()]
        return JSONResponse(data)

    async def api_metrics(request: Request):
        body = await request.json()
        brand = body.get("brand") or state.active_brand
        if is_hub(brand):
            return _err("Scegli un brand: i numeri appartengono a un brand.")
        try:
            day = date.fromisoformat(str(body.get("data") or date.today().isoformat()))
            if day > date.today():
                return _err("La data è nel futuro")
            path = state.store.brand_dir(brand) / "09-crescita" / "metriche.csv"
            saved = await asyncio.to_thread(upsert_metrics, path, day, body.get("valori") or {}, state.store.tipo_of(brand))
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("data_changed")
        return JSONResponse(saved)

    async def api_goal(request: Request):
        body = await request.json()
        brand = body.get("brand") or state.active_brand
        try:
            goal = state.store.set_goal(brand, str(body.get("etichetta") or ""), str(body.get("metrica") or ""), body.get("target"))
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("data_changed")
        return JSONResponse({"obiettivo": goal})

    async def api_inbox(request: Request):
        from urllib.parse import unquote
        brand = request.query_params.get("brand") or state.active_brand
        name = unquote(request.headers.get("x-nome-file") or request.query_params.get("nome") or "file")
        content = await request.body()
        if not content:
            return _err("File vuoto")
        try:
            saved = await asyncio.to_thread(state.save_inbox_file, brand, name, content)
        except ValueError as exc:
            return _err(str(exc))
        return JSONResponse({"salvato": saved, "in_coda": len(state.routines.pending())})

    async def api_routines(request: Request):
        if request.method == "GET":
            return JSONResponse(state.routines.list())
        try:
            r = state.routines.create(await request.json())
        except (ValueError, TypeError) as exc:
            return _err(str(exc))
        bus.publish("state_changed", reason="routine")
        return JSONResponse(r)

    async def api_routine_item(request: Request):
        rid = request.path_params["rid"]
        try:
            if request.method == "DELETE":
                ok = state.routines.delete(rid)
                bus.publish("state_changed", reason="routine")
                return JSONResponse({"ok": ok})
            r = state.routines.update(rid, await request.json())
        except (ValueError, TypeError) as exc:
            return _err(str(exc))
        bus.publish("state_changed", reason="routine")
        return JSONResponse(r)

    async def api_routine_run(request: Request):
        r = state.routines.get(request.path_params["rid"])
        if not r:
            return _err("Routine non trovata", 404)
        n = state.routines.enqueue_routine(r, manual=True)
        return JSONResponse({"in_coda": n})

    async def api_activity(request: Request):
        brand = request.query_params.get("brand")
        return JSONResponse({"voci": state.activity.recent(40, brand if brand and not is_hub(brand) else None),
                             "motore": state.activity.summary()})

    async def api_backup(_request: Request):
        ok, msg = await asyncio.to_thread(git_backup, cfg.root)
        return JSONResponse({"ok": ok, "messaggio": msg})

    async def api_collegamento(_request: Request):
        try:
            fatti = await asyncio.to_thread(create_shortcuts, cfg.root)
        except Exception as exc:  # noqa: BLE001
            return JSONResponse({"ok": False, "messaggio": f"Non riesco a creare l'icona: {exc}"})
        if not fatti:
            return JSONResponse({"ok": False, "messaggio": "L'icona si crea solo su Windows."})
        return JSONResponse({"ok": True, "messaggio": "Fatto: trovi Neo sul desktop e nel menu Start."})

    async def api_overview(request: Request):
        brand = request.query_params.get("brand") or state.active_brand
        try:
            data = await asyncio.to_thread(state.store.overview, brand)
            await asyncio.to_thread(_enrich_overview, data, brand)
        except ValueError as exc:
            return _err(str(exc))
        return JSONResponse(data)

    def _enrich_overview(data: dict, brand: str) -> None:
        """Aggiunge alla panoramica i riepiloghi di CRM, spedizioni e il voto dei KPI (best effort)."""
        from datetime import date as _d
        today = _d.today()
        tipo = data.get("mondo") or state.store.tipo_of(brand)
        slugs = [b["slug"] for b in data["brands"]] if data.get("tipo") == "hub" else [brand]
        try:
            data["crm"] = crm_mod.summary_many(state.store, slugs, tipo, today)
        except Exception:  # noqa: BLE001
            data["crm"] = None
        if tipo == ECOMMERCE:
            try:
                data["spedizioni"] = ecom.orders_summary_many(state.store, slugs, today)
            except Exception:  # noqa: BLE001
                data["spedizioni"] = None
        try:
            k = kpi_mod.build_kpi(state.store, brand, 7)
            v = k["valutazione"]
            data["kpi"] = {"punteggio": v.get("punteggio"), "voto": v.get("voto"), "simbolo": v.get("simbolo"),
                           "collo": next((x["nome"] for x in k["kpi"] if x["id"] == v.get("collo")), None), "testo": v.get("testo"), "critici": [x["nome"] for x in k["kpi"] if x["stato"] == "critico"][:4],
                           "conteggio": {s: sum(1 for x in k["kpi"] if x["stato"] == s) for s in ("eccellente", "buono", "attenzione", "critico", "attesa")}}
        except Exception:  # noqa: BLE001
            data["kpi"] = None

    def _git(*args: str, timeout: int = 60) -> tuple[int, str]:
        import subprocess
        try:
            flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
            p = subprocess.run(["git", "-C", str(cfg.root), *args], capture_output=True, text=True,
                               timeout=timeout, creationflags=flags)
            return p.returncode, (p.stdout + p.stderr).strip()
        except (OSError, subprocess.SubprocessError) as exc:
            return 1, str(exc)

    async def api_check_update(_request: Request):
        code, out = await asyncio.to_thread(_git, "fetch", "--quiet")
        if code != 0:
            return JSONResponse({"disponibile": False, "messaggio": "Non riesco a controllare GitHub: " + out[:300]})
        code, count = await asyncio.to_thread(_git, "rev-list", "--count", "HEAD..@{u}")
        if code != 0:
            return JSONResponse({"disponibile": False, "messaggio": "Repository senza collegamento a GitHub."})
        n = int(count or 0) if count.isdigit() else 0
        _c, log = await asyncio.to_thread(_git, "log", "--format=%s", "HEAD..@{u}", "-n", "8")
        return JSONResponse({"disponibile": n > 0, "novita": [x for x in log.splitlines() if x][:8],
                             "messaggio": f"{n} aggiornamenti pronti" if n else "Neo è aggiornato."})

    async def api_apply_update(_request: Request):
        import os
        import subprocess
        script = cfg.root / "aggiorna.bat"
        if os.name != "nt" or not script.exists():
            return _err("Aggiornamento automatico disponibile solo su Windows: esegui aggiorna.bat", 400)
        import shutil
        # Si lancia una COPIA dello script (git pull non la tocca mentre gira) tramite un "start":
        # il cmd intermedio esce subito, così lo spegnimento di Neo (taskkill /T) non chiude anche l'aggiornamento.
        copia = cfg.root / "aggiorna-in-corso.bat"  # nella stessa cartella: lo script fa cd nella sua cartella
        shutil.copyfile(script, copia)
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP  # type: ignore[attr-defined]
        subprocess.Popen(f'cmd /c start "Aggiornamento Neo" /min cmd /c ""{copia}" silenzioso"', cwd=str(cfg.root),
                         creationflags=flags, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        bus.publish("notice", level="", text="Aggiornamento in corso: Neo si riavvia tra pochi secondi.")
        return JSONResponse({"ok": True})

    async def api_update_skills(_request: Request):
        updated = await asyncio.to_thread(state.store.update_skills)
        return JSONResponse({"aggiornati": updated})

    # ------------------------------------------------------------- estensioni di Claude Code
    async def api_extensions(request: Request):
        if request.method == "GET":
            return JSONResponse(await asyncio.to_thread(estensioni.status, cfg, state._read_prefs()))
        body = await request.json()
        ids = {o["id"] for o in estensioni.OPZIONI}
        if body.get("id") not in ids:
            return _err("Opzione sconosciuta")
        saved = dict(state._read_prefs().get("estensioni") or {})
        saved[body["id"]] = bool(body.get("attiva"))
        state.save_prefs(estensioni=saved)
        state.apply_extensions()
        bus.publish("state_changed", reason="estensioni")
        return JSONResponse(await asyncio.to_thread(estensioni.status, cfg, state._read_prefs()))

    async def api_extensions_install(_request: Request):
        import os
        import subprocess
        script = cfg.root / "installa-plugin-claude.bat"
        if os.name != "nt" or not script.exists():
            return _err("L'installazione si avvia solo su Windows: esegui installa-plugin-claude.bat", 400)
        # "start" la rende indipendente: se Neo si riavvia (aggiornamento) la finestra dell'installazione resta aperta
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP  # type: ignore[attr-defined]
        subprocess.Popen(f'cmd /c start "Plugin di Claude Code per Neo" "{script}" -Automatico', cwd=str(cfg.root),
                         creationflags=flags, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return JSONResponse({"ok": True, "messaggio": "Si è aperta la finestra dell'installazione: fa tutto da sola "
                                                      "(se Windows chiede il permesso di amministratore, clicca Sì). "
                                                      "Alla fine riapri questa scheda per vedere la verifica."})

    # ------------------------------------------------------------- Strix
    def _brand_of(value) -> str:
        brand = value or state.active_brand
        state.store.brand_dir(brand)  # valida
        return brand

    async def api_strix(request: Request):
        try:
            brand = _brand_of(request.query_params.get("brand"))
        except ValueError as exc:
            return _err(str(exc))
        return JSONResponse(await asyncio.to_thread(state.strix.snapshot, brand))

    async def api_strix_start(request: Request):
        body = await request.json()
        if not body.get("autorizzato"):
            return _err("Conferma che il sito o il codice è tuo o che hai il permesso di testarlo.")
        try:
            brand = _brand_of(body.get("brand"))
            run = await asyncio.to_thread(state.strix.start, brand, str(body.get("target") or ""),
                                          str(body.get("modalita") or ""), str(body.get("istruzioni") or ""))
        except ValueError as exc:
            return _err(str(exc))
        except RuntimeError as exc:
            return _err(str(exc), 409)
        except OSError as exc:
            return _err(f"Non riesco ad avviare Strix: {exc}", 500)
        return JSONResponse(run)

    async def api_strix_stop(_request: Request):
        return JSONResponse({"fermato": await asyncio.to_thread(state.strix.stop)})

    async def api_strix_settings(request: Request):
        body = await request.json()
        try:
            saved = state.strix.save_settings(body)
            chiave = str(body.get("chiave") or "").strip()
            if chiave:
                key_name = STRIX_FONTI[saved["fonte"]]["chiave"]
                await asyncio.to_thread(estensioni.env_write, cfg.root / ".env", key_name, chiave)
                if key_name == "FREELLMAPI_API_KEY":  # serve anche al server MCP di FreeLLMAPI in Claude Code
                    await asyncio.to_thread(estensioni.set_user_env, key_name, chiave)
        except ValueError as exc:
            return _err(str(exc))
        return JSONResponse(await asyncio.to_thread(state.strix.snapshot, _brand_of(body.get("brand"))))

    async def api_open_path(request: Request):
        """Apre in Esplora file una cartella del workspace (es. i risultati di Strix)."""
        body = await request.json()
        try:
            path = state.store.safe_path(str(body.get("percorso") or ""))
        except ValueError as exc:
            return _err(str(exc), 403)
        import os
        if path.is_dir() and hasattr(os, "startfile"):
            os.startfile(str(path))  # type: ignore[attr-defined]
            return JSONResponse({"ok": True})
        return JSONResponse({"ok": False, "cartella": str(path)})

    # ------------------------------------------------------------- KPI
    def _scope(request: Request) -> str:
        brand = request.query_params.get("brand") or state.active_brand
        state.store.brand_dir(brand)
        if not is_hub(brand) and not (state.store.brand_dir(brand) / "stato.yaml").exists():
            raise ValueError("Brand non trovato")
        return brand

    async def api_kpi(request: Request):
        try:
            brand = _scope(request)
            giorni = int(request.query_params.get("giorni") or 7)
            return JSONResponse(await asyncio.to_thread(kpi_mod.build_kpi, state.store, brand, giorni))
        except ValueError as exc:
            return _err(str(exc))

    async def api_kpi_range(request: Request):
        body = await request.json()
        brand = body.get("brand") or state.active_brand
        try:
            await asyncio.to_thread(kpi_mod.save_range, state.store, brand, str(body.get("id") or ""), body.get("min"), body.get("max"))
            data = await asyncio.to_thread(kpi_mod.build_kpi, state.store, brand, int(body.get("giorni") or 7))
        except ValueError as exc:
            return _err(str(exc))
        return JSONResponse(data)

    # ------------------------------------------------------------- CRM
    async def api_crm(request: Request):
        if request.method == "GET":
            try:
                return JSONResponse(await asyncio.to_thread(crm_mod.board, state.store, _scope(request)))
            except ValueError as exc:
                return _err(str(exc))
        body = await request.json()
        try:
            c = await asyncio.to_thread(crm_mod.add, state.store, body.get("brand") or state.active_brand, body)
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("crm_changed", brand=body.get("brand"))
        return JSONResponse(c)

    async def api_crm_item(request: Request):
        brand, cid = request.path_params["brand"], request.path_params["cid"]
        try:
            if request.method == "DELETE":
                ok = await asyncio.to_thread(crm_mod.delete, state.store, brand, cid)
                res = {"ok": ok}
            else:
                c = await asyncio.to_thread(crm_mod.update, state.store, brand, cid, await request.json())
                if c is None:
                    return _err("Contatto non trovato", 404)
                res = c
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("crm_changed", brand=brand)
        return JSONResponse(res)

    async def api_crm_import(request: Request):
        brand = request.query_params.get("brand") or state.active_brand
        text = (await request.body()).decode("utf-8-sig", errors="replace")
        try:
            res = await asyncio.to_thread(crm_mod.import_csv, state.store, brand, text, request.query_params.get("stadio"))
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("crm_changed", brand=brand)
        return JSONResponse(res)

    async def api_crm_export(request: Request):
        brand = request.query_params.get("brand") or state.active_brand
        try:
            text = await asyncio.to_thread(crm_mod.export_csv, state.store, brand)
        except ValueError as exc:
            return _err(str(exc))
        return Response("\ufeff" + text, media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="crm-{brand}.csv"'})

    # ------------------------------------------------------------- e-commerce: spedizioni e sito
    async def api_orders(request: Request):
        if request.method == "GET":
            try:
                return JSONResponse(await asyncio.to_thread(ecom.shipments_board, state.store, _scope(request)))
            except ValueError as exc:
                return _err(str(exc))
        body = await request.json()
        brand = body.get("brand") or state.active_brand
        try:
            o = await asyncio.to_thread(ecom.add_order, state.store, brand, body)
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("orders_changed", brand=brand)
        return JSONResponse(o)

    async def api_order_item(request: Request):
        brand, oid = request.path_params["brand"], request.path_params["oid"]
        try:
            if request.method == "DELETE":
                res = {"ok": await asyncio.to_thread(ecom.delete_order, state.store, brand, oid)}
            else:
                o = await asyncio.to_thread(ecom.update_order, state.store, brand, oid, await request.json())
                if o is None:
                    return _err("Ordine non trovato", 404)
                res = o
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("orders_changed", brand=brand)
        return JSONResponse(res)

    async def api_orders_import(request: Request):
        brand = request.query_params.get("brand") or state.active_brand
        text = (await request.body()).decode("utf-8-sig", errors="replace")
        try:
            res = await asyncio.to_thread(ecom.import_orders, state.store, brand, text)
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("orders_changed", brand=brand)
        return JSONResponse(res)

    async def api_orders_settings(request: Request):
        body = await request.json()
        brand = body.get("brand") or state.active_brand
        try:
            await asyncio.to_thread(ecom.save_settings, state.store, brand, body)
            return JSONResponse(await asyncio.to_thread(ecom.shipments_board, state.store, brand))
        except ValueError as exc:
            return _err(str(exc))

    async def api_site(request: Request):
        try:
            if request.method == "GET":
                return JSONResponse(await asyncio.to_thread(ecom.site, state.store, _scope(request)))
            body = await request.json()
            brand = body.get("brand") or state.active_brand
            data = await asyncio.to_thread(ecom.save_site, state.store, brand, body)
        except ValueError as exc:
            return _err(str(exc))
        bus.publish("state_changed", brand=brand)
        return JSONResponse(data)

    async def on_startup():
        bus.bind_loop(asyncio.get_running_loop())
        v = cfg.voce
        if stt.available():
            stt.preload(v.get("modello_whisper", "small"))
        if v.get("parola_attivazione_attiva"):
            threading.Thread(target=state.start_listener, daemon=True).start()
        state.watcher.start()
        state.routines.start()
        if cfg.data["workspace"].get("brief_automatico_mattino") and state.brain.ready:
            if state._read_prefs().get("ultimo_brief") != date.today().isoformat():
                await api_brief(None)  # type: ignore[arg-type]

    async def on_shutdown():
        state.stop_listener()
        state.watcher.stop()
        state.routines.stop()
        state.strix.stop()
        for brand in state.brain.busy_brands():
            state.brain.stop(brand=brand)

    routes = [
        Route("/", index),
        Route("/api/stato", api_state),
        Route("/api/eventi", api_events),
        Route("/api/chat", api_chat, methods=["POST"]),
        Route("/api/stop", api_stop, methods=["POST"]),
        Route("/api/cronologia", api_history),
        Route("/api/nuova-conversazione", api_new_session, methods=["POST"]),
        Route("/api/brand", api_brands, methods=["GET", "POST"]),
        Route("/api/brand-attivo", api_active, methods=["POST"]),
        Route("/api/modalita", api_mode, methods=["POST"]),
        Route("/api/task", api_tasks, methods=["GET", "POST"]),
        Route("/api/task/{brand}/{task_id}", api_task_item, methods=["PATCH", "DELETE"]),
        Route("/api/file", api_files),
        Route("/api/file/leggi", api_file),
        Route("/api/apri-cartella", api_open_folder, methods=["POST"]),
        Route("/api/stt", api_stt, methods=["POST"]),
        Route("/api/tts", api_tts, methods=["POST"]),
        Route("/api/voce", api_voice, methods=["POST"]),
        Route("/api/brief", api_brief, methods=["POST"]),
        Route("/api/aggiorna-skill", api_update_skills, methods=["POST"]),
        Route("/api/panoramica", api_overview),
        Route("/api/rete", api_network),
        Route("/api/cruscotto", api_dashboard),
        Route("/api/metriche", api_metrics, methods=["POST"]),
        Route("/api/obiettivo", api_goal, methods=["POST"]),
        Route("/api/inbox", api_inbox, methods=["POST"]),
        Route("/api/routine", api_routines, methods=["GET", "POST"]),
        Route("/api/routine/{rid}", api_routine_item, methods=["PATCH", "DELETE"]),
        Route("/api/routine/{rid}/esegui", api_routine_run, methods=["POST"]),
        Route("/api/attivita", api_activity),
        Route("/api/backup", api_backup, methods=["POST"]),
        Route("/api/collegamento", api_collegamento, methods=["POST"]),
        Route("/api/aggiornamenti", api_check_update),
        Route("/api/aggiorna", api_apply_update, methods=["POST"]),
        Route("/api/estensioni", api_extensions, methods=["GET", "POST"]),
        Route("/api/estensioni/installa", api_extensions_install, methods=["POST"]),
        Route("/api/strix", api_strix),
        Route("/api/strix/avvia", api_strix_start, methods=["POST"]),
        Route("/api/strix/ferma", api_strix_stop, methods=["POST"]),
        Route("/api/strix/impostazioni", api_strix_settings, methods=["POST"]),
        Route("/api/apri-percorso", api_open_path, methods=["POST"]),
        Route("/api/mondo", api_world, methods=["POST"]),
        Route("/api/kpi", api_kpi),
        Route("/api/kpi/range", api_kpi_range, methods=["POST"]),
        Route("/api/crm", api_crm, methods=["GET", "POST"]),
        Route("/api/crm/importa", api_crm_import, methods=["POST"]),
        Route("/api/crm/esporta", api_crm_export),
        Route("/api/crm/{brand}/{cid}", api_crm_item, methods=["PATCH", "DELETE"]),
        Route("/api/spedizioni", api_orders, methods=["GET", "POST"]),
        Route("/api/spedizioni/importa", api_orders_import, methods=["POST"]),
        Route("/api/spedizioni/impostazioni", api_orders_settings, methods=["POST"]),
        Route("/api/spedizioni/{brand}/{oid}", api_order_item, methods=["PATCH", "DELETE"]),
        Route("/api/sito", api_site, methods=["GET", "POST"]),
        Mount("/static", app=StaticFiles(directory=str(WEB_DIR)), name="static"),
    ]
    @contextlib.asynccontextmanager
    async def lifespan(_app):
        await on_startup()
        try:
            yield
        finally:
            await on_shutdown()

    app = Starlette(routes=routes, lifespan=lifespan)
    app.state.assistente = state
    return app
