import shutil
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


@pytest.fixture()
def cfg(tmp_path):
    """Configurazione isolata: workspace e dati in una cartella temporanea, cervello = finto Claude."""
    from app.config import load_config

    root = tmp_path / "app"
    root.mkdir()
    shutil.copytree(ROOT / "workspace_template", root / "workspace_template")
    shutil.copytree(ROOT / "memoria_template", root / "memoria_template")
    fake = ROOT / "tests" / "fake_claude.py"
    launcher = root / ("claude.bat" if sys.platform == "win32" else "claude")
    if sys.platform == "win32":
        launcher.write_text(f'@"{sys.executable}" "{fake}" %*\r\n', encoding="utf-8")
    else:
        launcher.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{fake}" "$@"\n', encoding="utf-8")
        launcher.chmod(0o755)
    base = yaml.safe_load((ROOT / "config.yaml").read_text(encoding="utf-8"))
    base["cervello"]["claude_path"] = str(launcher)
    base["cervello"]["cartelle_extra"] = []
    base["voce"]["parola_attivazione_attiva"] = False
    base["memoria"] = {"attiva": True, "vault": str(tmp_path / "vault")}
    (root / "config.yaml").write_text(yaml.safe_dump(base, allow_unicode=True), encoding="utf-8")
    return load_config(root / "config.yaml")
