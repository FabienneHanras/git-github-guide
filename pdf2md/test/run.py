#!/usr/bin/env python3
"""Lance la conversion des PDF de contrôle dans Chromium et écrit les .md produits.

    python3 run.py <dossier_pdf> <dossier_sortie> [reglages_json]

Sert le dépôt en local, charge harness.html, convertit chaque PDF trouvé, puis
enregistre le Markdown, le rapport et l'archive ZIP pour inspection.
"""

import base64
import functools
import http.server
import json
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

RACINE = Path(__file__).resolve().parents[2]
PORT = 8765
CHROME = "/opt/pw-browsers/chromium-1194/chrome-linux/chrome"


def servir():
    handler = functools.partial(
        http.server.SimpleHTTPRequestHandler, directory=str(RACINE)
    )
    handler.log_message = lambda *a, **k: None

    class Serveur(socketserver.TCPServer):
        allow_reuse_address = True

    srv = Serveur(("127.0.0.1", PORT), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def main():
    entree = Path(sys.argv[1])
    sortie = Path(sys.argv[2])
    reglages = json.loads(sys.argv[3]) if len(sys.argv) > 3 else {}
    sortie.mkdir(parents=True, exist_ok=True)

    pdfs = sorted(entree.glob("*.pdf"))
    if not pdfs:
        print("aucun PDF dans", entree)
        return 1

    srv = servir()
    code = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        page = nav.new_page()
        page.on("console", lambda m: print(f"  [console:{m.type}]", m.text[:400]))
        page.on("pageerror", lambda e: print("  [pageerror]", str(e)[:400]))
        page.goto(f"http://127.0.0.1:{PORT}/pdf2md/test/harness.html")
        page.wait_for_function("window.pret === true", timeout=20000)

        for pdf in pdfs:
            b64 = base64.b64encode(pdf.read_bytes()).decode()
            print(f"→ {pdf.name}")
            try:
                r = page.evaluate(
                    "([b64, nom, reg]) => window.convertirBase64(b64, nom, reg)",
                    [b64, pdf.name, reglages],
                )
            except Exception as exc:  # noqa: BLE001
                print("  ÉCHEC:", str(exc)[:600])
                code = 1
                continue

            (sortie / f"{pdf.stem}.md").write_text(r["markdown"], encoding="utf-8")
            (sortie / f"{pdf.stem}.rapport.json").write_text(
                json.dumps({"rapport": r["rapport"], "images": r["images"],
                            "zipTaille": r["zipTaille"]}, indent=1, ensure_ascii=False),
                encoding="utf-8",
            )
            (sortie / f"{pdf.stem}.zip").write_bytes(base64.b64decode(r["zipBase64"]))
            print(f"  {len(r['markdown'])} caractères, "
                  f"{len(r['images'])} image(s), zip {r['zipTaille']} octets")
        nav.close()
    srv.shutdown()
    return code


if __name__ == "__main__":
    raise SystemExit(main())
