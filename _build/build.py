#!/usr/bin/env python3
"""Byg den statiske hjemmeside ud fra designets .dc.html-filer.

Kilder:  _build/kilde/*.dc.html  (kopier fra designet på claude.ai)
         _build/kilde/img/<blob-id>.png  (billeder fra designet)
Output:  sidens mapper i repo-roden (100/, hvad-er-familieopstilling/ ...)

Kør:  python3 _build/build.py          (den rigtige side)
      python3 _build/build.py --test   (testudgave på /test/ ud fra _build/test-kilde/)
"""
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KILDE = ROOT / "_build" / "kilde"

# Designfil -> sidens sti på briandegn.dk (mappe med index.html)
SIDER = {
    "Main.dc.html": "familieopstilling/100/",
    "KomMed.dc.html": "familieopstilling/100/kom-med/",
    "DetPraktiske.dc.html": "familieopstilling/100/det-praktiske/",
    "Familieopstilling.dc.html": "familieopstilling/hvad-er-familieopstilling/",
    "OmMig.dc.html": "familieopstilling/om-mig/",
    "Privatlivspolitik.dc.html": "familieopstilling/privatlivspolitik/",
}

# Testudgaven: samme sider under /test/ (bygges fra _build/test-kilde/, røres ikke ved "publicér")
TEST_KILDE = ROOT / "_build" / "test-kilde"
TEST_SIDER = {
    "Main.dc.html": "test/",
    "KomMed.dc.html": "test/kom-med/",
    "DetPraktiske.dc.html": "test/det-praktiske/",
    "Familieopstilling.dc.html": "test/hvad-er-familieopstilling/",
    "OmMig.dc.html": "test/om-mig/",
    "Privatlivspolitik.dc.html": "test/privatlivspolitik/",
}
TEST_BANNER = (
    '<div style="background:#2E211B;color:#FDFAF6;font-family:system-ui,sans-serif;'
    'font-size:14px;text-align:center;padding:8px 12px">Testudgave – ikke den rigtige side</div>'
)

# Sider der kun sender videre (gammel eller kort adresse -> ny adresse)
OMDIRIGERINGER = {
    "": "familieopstilling/100/",
    "familieopstilling/": "familieopstilling/100/",
    "100/": "familieopstilling/100/",
    "100/det-praktiske/": "familieopstilling/100/det-praktiske/",
    "hvad-er-familieopstilling/": "familieopstilling/hvad-er-familieopstilling/",
    "om-mig/": "familieopstilling/om-mig/",
    "privatlivspolitik/": "familieopstilling/privatlivspolitik/",
}

# Billed-id i designet -> filnavn på hjemmesiden
BILLEDER = {
    "7d4e2ea43717c09ad48f0f40875405e2": "rundkreds.jpg",
    "de6a0b9eee0b4f3530dad7ab6a5dd8ae": "loftsrum.jpg",
    "d63dd1ad1c3009b0b87232d11b548a9c": "rebnetvaerk.jpg",
    "4448f4820681c648d3891e622638c867": "familiesystem.jpg",
    "587cc28a9bdc237c48d39d0b588b8315": "portraet.jpg",
    "8645b7135f03cc0c7eefcd290ada7512": "relationelt-diagram.jpg",
    "75c02db779e8f5c3d8f7599e86d19c36": "familierelationer.jpg",
    "d88c588c2f3d75c2e22488aea26019a8": "familierelationer-2.jpg",
    "86a620bdaa4ab8510d1ce7e3cad2ae95": "rundkreds-akvarel.jpg",
    "fc673c41c54d3f672113f8ff7c613afe": "relationelt-diagram-2.jpg",
    "e98f8828d9762a2e4638cfdf8812475b": "relationelt-diagram-3.jpg",
    "e1956d590119a8bf668d337c90067053": "relationelt-diagram-4.jpg",
    "691c4c8fd6f967fa018b65eb0d0eda36": "rundkreds-illustration-2.jpg",
    "514760d7ce4aa06869f445dd2fc27e48": "familierelationer-3.jpg",
    "1e38911e7c07013b679cf7c177db2435": "relationelt-diagram-5.jpg",
}

# Sæt til False, når siden skal kunne findes på Google.
SKJUL_FOR_SOEGEMASKINER = True


def rel(fra: str, til: str) -> str:
    """Relativ sti fra mappen `fra` til mappen/filen `til` (begge fra roden)."""
    r = os.path.relpath(til or ".", fra or ".")
    if r == ".":
        return "./"
    if til.endswith("/") and not r.endswith("/"):
        r += "/"
    return r


def toggle_state(navn: str) -> str:
    m = re.fullmatch(r"toggle(Faq\d+)", navn)
    if m:
        return m.group(1)[0].lower() + m.group(1)[1:]
    m = re.fullmatch(r"toggle(\w+)", navn)
    if not m:
        raise ValueError(f"Ukendt handling: {navn}")
    return "open" + m.group(1)


def byg_billeder():
    from PIL import Image

    ud = ROOT / "img"
    ud.mkdir(exist_ok=True)
    for blob, navn in BILLEDER.items():
        kilde = KILDE / "img" / f"{blob}.png"
        maal = ud / navn
        if maal.exists() and maal.stat().st_mtime >= kilde.stat().st_mtime:
            continue
        im = Image.open(kilde).convert("RGB")
        im.thumbnail((1800, 1800))
        im.save(maal, "JPEG", quality=84, optimize=True, progressive=True)
        print("billede:", maal.relative_to(ROOT))


def byg_side(fil: str, sti: str, sider=None, kilde=None, test=False) -> str:
    sider = sider or SIDER
    src = ((kilde or KILDE) / fil).read_text(encoding="utf-8")

    title = re.search(r"<title>(.*?)</title>", src, re.S).group(1).strip()
    lang = re.search(r'<html lang="([^"]+)"', src).group(1)
    helmet = re.search(r"<helmet>(.*?)</helmet>", src, re.S).group(1).strip()
    body = re.search(r"</helmet>(.*?)</x-dc>", src, re.S).group(1).strip()

    # Fold-ud-felter: <sc-if value="{{ x }}"> -> skjult blok, som site.js viser
    body = re.sub(
        r'<sc-if value="\{\{\s*(\w+)\s*\}\}"[^>]*>',
        r'<div data-sc="\1" style="display:none">',
        body,
    )
    body = body.replace("</sc-if>", "</div>")
    body = re.sub(
        r'onClick="\{\{\s*(\w+)\s*\}\}"',
        lambda m: f'data-toggle="{toggle_state(m.group(1))}"',
        body,
    )
    body = re.sub(r'aria-expanded="\{\{\s*\w+\s*\}\}"', 'aria-expanded="false"', body)

    # Billeder
    def blob(m):
        bid = m.group(1)
        if bid not in BILLEDER:
            raise ValueError(f"{fil}: billede {bid} mangler i BILLEDER")
        return rel(sti, "img/" + BILLEDER[bid])

    body = re.sub(r"/_blob/([0-9a-f]+)", blob, body)

    # Links mellem siderne
    def link(m):
        maal, anker = m.group(1), m.group(2) or ""
        return f'href="{rel(sti, sider[maal])}{anker}"'

    body = re.sub(r'href="(\w+\.dc\.html)(#[\w-]+)?"', link, body)

    rest = re.findall(r"\{\{[^}]*\}\}|\.dc\.html|_blob", body + helmet)
    if rest:
        raise ValueError(f"{fil}: ikke-konverterede rester: {sorted(set(rest))}")

    if test:
        body = TEST_BANNER + "\n" + body
    robots = '<meta name="robots" content="noindex">\n' if (SKJUL_FOR_SOEGEMASKINER or test) else ""
    return f"""<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{robots}<title>{title}</title>
{helmet}
</head>
<body>
{body}
<script src="{rel(sti, 'assets/site.js')}"></script>
</body>
</html>
"""


def byg_omdirigering(fra: str, til: str) -> str:
    r = rel(fra, til)
    robots = '<meta name="robots" content="noindex">\n' if SKJUL_FOR_SOEGEMASKINER else ""
    return f"""<!doctype html>
<html lang="da">
<head>
<meta charset="utf-8">
{robots}<title>Brian Degn</title>
<meta http-equiv="refresh" content="0; url={r}">
<link rel="canonical" href="{r}">
</head>
<body>
<p><a href="{r}">Gå videre</a></p>
</body>
</html>
"""


def main():
    byg_billeder()
    if "--test" in sys.argv:
        for fil, sti in TEST_SIDER.items():
            html = byg_side(fil, sti, sider=TEST_SIDER, kilde=TEST_KILDE, test=True)
            ud = ROOT / sti / "index.html"
            ud.parent.mkdir(parents=True, exist_ok=True)
            ud.write_text(html, encoding="utf-8")
            print("test:", ud.relative_to(ROOT))
        return
    for fra, til in OMDIRIGERINGER.items():
        ud = ROOT / fra / "index.html"
        ud.parent.mkdir(parents=True, exist_ok=True)
        ud.write_text(byg_omdirigering(fra, til), encoding="utf-8")
        print("videre:", ud.relative_to(ROOT), "->", til)
    for fil, sti in SIDER.items():
        html = byg_side(fil, sti)
        ud = ROOT / sti / "index.html"
        ud.parent.mkdir(parents=True, exist_ok=True)
        ud.write_text(html, encoding="utf-8")
        print("side:", ud.relative_to(ROOT))


if __name__ == "__main__":
    sys.exit(main())
