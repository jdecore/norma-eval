"""Servidor MCP real de NormaEval para consultar BCN LeyChile y enrutar consultas.

Compatible con Claude Code, Cursor, Codex y Antigravity (transporte stdio).
Ejecutar: python server.py
"""

from __future__ import annotations

import sys
from pathlib import Path

# Permitir importar bcn_client y classifier desde ../backend
BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from dataclasses import asdict
from mcp.server.fastmcp import FastMCP

from bcn_client import get_live_bcn_articles
from classifier import evaluate_query

mcp = FastMCP("norma-eval-bcn")


@mcp.tool()
def consultar_norma_bcn(dominio: str = "TODOS") -> dict:
    """Obtiene artículos oficiales en vivo desde BCN LeyChile (OGUC 8201 y Código de Aguas 5605).

    Args:
        dominio: 'DOM_OGUC', 'DGA_AGUAS' o 'TODOS'.
    """
    articles = get_live_bcn_articles()
    if dominio != "TODOS":
        articles = [a for a in articles if a.domain == dominio]
    return {
        "fuente": "Biblioteca del Congreso Nacional de Chile (BCN LeyChile)",
        "total": len(articles),
        "articulos": [asdict(a) for a in articles],
    }


@mcp.tool()
def enrutar_consulta(query: str) -> dict:
    """Ejecuta el router jerárquico (50 -> 10 tools) y devuelve el estado JSON estructurado para subagentes."""
    result = evaluate_query(query)
    return asdict(result)


@mcp.tool()
def estimar_ahorro_gcp(
    municipios: int = 23,
    expedientes_mes: int = 180,
    porcentaje_local: int = 38,
    input_usd_mtok: float = 3.0,
    output_usd_mtok: float = 15.0,
    clp_por_usd: int = 940,
) -> dict:
    """Calcula el ahorro mensual y anual en CLP al filtrar consultas localmente antes de Google Cloud / LLM."""
    consultas_mes = municipios * expedientes_mes * 8
    costo_consulta_usd = (4000 / 1_000_000) * input_usd_mtok + (800 / 1_000_000) * output_usd_mtok
    costo_consulta_clp = costo_consulta_usd * clp_por_usd
    gasto_sin_router_clp = round(consultas_mes * costo_consulta_clp)
    ahorro_mes_clp = round(gasto_sin_router_clp * (porcentaje_local / 100))
    return {
        "municipios": municipios,
        "consultas_mes": consultas_mes,
        "costo_consulta_clp": round(costo_consulta_clp, 1),
        "gasto_100pct_nube_clp": gasto_sin_router_clp,
        "ahorro_mensual_clp": ahorro_mes_clp,
        "ahorro_anual_clp": ahorro_mes_clp * 12,
    }


if __name__ == "__main__":
    mcp.run()
