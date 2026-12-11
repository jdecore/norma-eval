"""Cliente en vivo para la API pública de BCN LeyChile (OGUC 8201 y LGUC 13560).

Obtiene texto legal real y vigencias oficiales directamente desde nuevo.leychile.cl
sin inventar contenido normativo, manteniendo bajo consumo de RAM (<512 MB).
"""

from __future__ import annotations

import html
import json
import re
import time
import urllib.request
from dataclasses import dataclass

BCN_URL_TEMPLATE = "https://nuevo.leychile.cl/servicios/Navegar/get_norma_json?idNorma={norm_id}"
USER_AGENT = "NormaEval/1.0 (+https://github.com/jdecore/norma-eval)"


@dataclass
class LiveArticle:
    id: str
    norm_id: str
    source: str
    article: str
    hierarchy: str  # "ley" | "ordenanza" | "local"
    vigencia: str
    full_text: str
    highlight: str
    url: str
    fetched_live: bool


_CACHE: dict[str, tuple[float, list[LiveArticle]]] = {}
_CACHE_TTL_SECONDS = 3600  # 1 hora en memoria


def _clean_html(raw: str) -> str:
    text = re.sub(r"<[^>]+>", " ", raw)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def _collect_text(nodes: list[dict]) -> str:
    parts: list[str] = []
    stack = list(reversed(nodes))
    while stack:
        node = stack.pop()
        t = node.get("t")
        if t:
            cleaned = _clean_html(t)
            if cleaned:
                parts.append(cleaned)
        children = node.get("h")
        if isinstance(children, list) and children:
            stack.extend(reversed(children))
    return " ".join(parts)


def _extract_snippet(full_text: str, pattern: str, max_len: int = 420) -> str | None:
    m = re.search(pattern, full_text, flags=re.IGNORECASE)
    if not m:
        return None
    start = max(0, m.start())
    snippet = full_text[start : start + max_len].strip()
    if len(full_text) > start + max_len:
        snippet = snippet.rsplit(" ", 1)[0] + "..."
    return snippet


def fetch_norma_live(norm_id: str) -> dict:
    url = BCN_URL_TEMPLATE.format(norm_id=norm_id)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=12) as resp:
        return json.loads(resp.read().decode("utf-8"))


def get_live_bcn_articles() -> list[LiveArticle]:
    now = time.time()
    cached = _CACHE.get("all")
    if cached and (now - cached[0]) < _CACHE_TTL_SECONDS:
        return cached[1]

    articles: list[LiveArticle] = []

    # 1. OGUC — Decreto 47 (idNorma=8201)
    try:
        oguc = fetch_norma_live("8201")
        meta = oguc.get("metadatos", {})
        vigencias = meta.get("vigencias", [])
        vigencia = vigencias[0].get("desde", "vigente") if vigencias else "vigente"
        combined = _collect_text(oguc.get("html", []))

        art_263 = _extract_snippet(combined, r"Art[ií]culo\s+2\.6\.3\.?")
        if art_263:
            articles.append(
                LiveArticle(
                    id="OGUC_2_6_3",
                    norm_id="8201",
                    source="OGUC — Decreto 47 (BCN LeyChile en vivo)",
                    article="Artículo 2.6.3 (Distanciamientos y rasantes)",
                    hierarchy="ordenanza",
                    vigencia=vigencia,
                    full_text=art_263,
                    highlight=art_263[:160],
                    url="https://www.bcn.cl/leychile/navegar?idNorma=8201",
                    fetched_live=True,
                )
            )

        art_516 = _extract_snippet(combined, r"Art[ií]culo\s+5\.1\.6\.?")
        if art_516:
            articles.append(
                LiveArticle(
                    id="OGUC_5_1_6",
                    norm_id="8201",
                    source="OGUC — Decreto 47 (BCN LeyChile en vivo)",
                    article="Artículo 5.1.6 (Antecedentes permiso de edificación)",
                    hierarchy="ordenanza",
                    vigencia=vigencia,
                    full_text=art_516,
                    highlight=art_516[:160],
                    url="https://www.bcn.cl/leychile/navegar?idNorma=8201",
                    fetched_live=True,
                )
            )
    except Exception:
        pass

    # 2. LGUC — DFL 458 (idNorma=13560)
    try:
        lguc = fetch_norma_live("13560")
        meta = lguc.get("metadatos", {})
        vigencias = meta.get("vigencias", [])
        vigencia = vigencias[0].get("desde", "vigente") if vigencias else "vigente"
        combined = _collect_text(lguc.get("html", []))

        art_116 = _extract_snippet(combined, r"Art[ií]culo\s+116\.?")
        if art_116:
            articles.append(
                LiveArticle(
                    id="LGUC_116",
                    norm_id="13560",
                    source="LGUC — DFL 458 (BCN LeyChile en vivo)",
                    article="Artículo 116 (Permiso de la Dirección de Obras Municipales)",
                    hierarchy="ley",
                    vigencia=vigencia,
                    full_text=art_116,
                    highlight=art_116[:160],
                    url="https://www.bcn.cl/leychile/navegar?idNorma=13560",
                    fetched_live=True,
                )
            )
    except Exception:
        pass

    if articles:
        _CACHE["all"] = (now, articles)
    return articles
