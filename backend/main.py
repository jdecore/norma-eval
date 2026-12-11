"""API FastAPI + Servidor MCP HTTP en vivo de NormaEval (BCN LeyChile + PDF)."""

from __future__ import annotations

import io
from dataclasses import asdict
import httpx
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from pypdf import PdfReader

from bcn_client import get_live_bcn_articles
from classifier import MODEL_ID, evaluate_query

app = FastAPI(
    title="NormaEval API + MCP",
    description="Extracción real de PDF, router normativo BCN LeyChile y servidor MCP HTTP.",
    version="3.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


class EvaluateRequest(BaseModel):
    query: str = Field(..., min_length=5, max_length=1200)


def _enrich_with_bcn(data: dict) -> dict:
    live_articles = get_live_bcn_articles()
    if data.get("citation") and live_articles:
        cid = data["citation"]["id"]
        for art in live_articles:
            if art.id == cid:
                data["citation"]["source"] = art.source
                data["citation"]["full_text"] = art.full_text
                data["citation"]["highlight"] = art.highlight
                data["citation"]["vigencia"] = art.vigencia
                data["citation"]["fetched_live"] = True
                break
    return data


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "model": MODEL_ID,
        "mcp_endpoint": "/mcp",
        "pdf_upload": "/api/analyze-pdf",
    }


@app.get("/api/bcn-live")
def bcn_live() -> dict:
    articles = get_live_bcn_articles()
    return {
        "source": "Biblioteca del Congreso Nacional de Chile (BCN LeyChile)",
        "fetched_live": len(articles) > 0,
        "count": len(articles),
        "articles": [asdict(a) for a in articles],
    }


@app.post("/api/evaluate")
def evaluate(payload: EvaluateRequest) -> dict:
    text = payload.query.strip()
    if len(text) < 5:
        raise HTTPException(status_code=422, detail="La consulta debe tener al menos 5 caracteres.")
    result = evaluate_query(text)
    return _enrich_with_bcn(asdict(result))


@app.post("/api/analyze-pdf")
async def analyze_pdf(file: UploadFile = File(...)) -> dict:
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Solo se aceptan archivos PDF.")
    raw = await file.read()
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="El PDF supera el límite de 10 MB.")
    try:
        reader = PdfReader(io.BytesIO(raw))
        pages = len(reader.pages)
        extracted = " ".join((p.extract_text() or "") for p in reader.pages[:5]).strip()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"No se pudo leer el PDF: {exc}") from exc

    query_text = f"{file.filename} {extracted[:900]}".strip()
    result = evaluate_query(query_text)
    data = _enrich_with_bcn(asdict(result))
    data["pdf_meta"] = {
        "filename": file.filename,
        "pages": pages,
        "chars_extracted": len(extracted),
        "preview": extracted[:240] if extracted else "(PDF escaneado sin capa de texto; clasificado por nombre de archivo)",
    }
    return data


# --- SERVIDOR MCP STREAMABLE HTTP (JSON-RPC 2.0) EN VIVO EN /mcp ---
MCP_TOOLS = [
    {
        "name": "consultar_norma_bcn",
        "description": "Obtiene artículos oficiales en vivo desde BCN LeyChile (OGUC 8201 y Código de Aguas 5605).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "dominio": {"type": "string", "enum": ["TODOS", "DOM_OGUC", "DGA_AGUAS"]},
            },
        },
    },
    {
        "name": "clasificar_expediente",
        "description": "Enruta una consulta o texto de expediente (DOM, DGA/Celeste, Conflicto o Fuera de Dominio) reduciendo 50 tools a 10.",
        "inputSchema": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
        },
    },
    {
        "name": "estimar_ahorro_gcp",
        "description": "Calcula el ahorro mensual y anual en CLP frente a 100% Google Cloud / LLM.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "municipios": {"type": "integer", "default": 23},
                "porcentaje_local": {"type": "integer", "default": 38},
            },
        },
    },
]


@app.get("/api/hf-proxy/{path:path}")
async def hf_proxy(path: str):
    """Proxy CORS en streaming para descargar pesos ONNX en el navegador sin bloqueo CORS."""
    allowed_prefix = "Xenova/paraphrase-multilingual-MiniLM-L12-v2/"
    if not path.startswith(allowed_prefix):
        raise HTTPException(status_code=403, detail="Solo se permite el modelo ONNX configurado.")
    target_url = f"https://huggingface.co/{path}"

    headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Expose-Headers": "Content-Length",
        "Cache-Control": "public, max-age=86400",
    }
    try:
        async with httpx.AsyncClient(follow_redirects=True, timeout=15.0) as client:
            head = await client.head(target_url)
            if "content-length" in head.headers:
                headers["Content-Length"] = head.headers["content-length"]
    except Exception:
        pass

    async def stream():
        async with httpx.AsyncClient(follow_redirects=True, timeout=60.0) as client:
            async with client.stream("GET", target_url) as resp:
                if resp.status_code >= 400:
                    raise HTTPException(status_code=resp.status_code, detail="Error al descargar desde Hugging Face.")
                async for chunk in resp.aiter_bytes(chunk_size=65536):
                    yield chunk

    return StreamingResponse(
        stream(),
        media_type="application/octet-stream",
        headers=headers,
    )


@app.post("/mcp")
async def mcp_http_endpoint(payload: dict) -> dict:
    req_id = payload.get("id", 1)
    method = payload.get("method", "")
    params = payload.get("params", {}) or {}

    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": "2025-03-26",
                "serverInfo": {"name": "norma-eval-bcn", "version": "3.0.0"},
                "capabilities": {"tools": {}},
            },
        }

    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": MCP_TOOLS}}

    if method == "tools/call":
        name = params.get("name")
        args = params.get("arguments", {}) or {}
        if name == "consultar_norma_bcn":
            dominio = args.get("dominio", "TODOS")
            arts = get_live_bcn_articles()
            if dominio != "TODOS":
                arts = [a for a in arts if a.domain == dominio]
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"content": [{"type": "text", "text": str([asdict(a) for a in arts])}]},
            }
        if name == "clasificar_expediente":
            q = str(args.get("query", "")).strip()
            res = _enrich_with_bcn(asdict(evaluate_query(q)))
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"content": [{"type": "text", "text": str(res)}]},
            }
        if name == "estimar_ahorro_gcp":
            munis = int(args.get("municipios", 23))
            pct = int(args.get("porcentaje_local", 38))
            consultas = munis * 180 * 8
            ahorro_clp = round(consultas * 22.6 * (pct / 100))
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [
                        {"type": "text", "text": f"Municipios: {munis}, Ahorro estimado: ${ahorro_clp:,} CLP/mes"}
                    ]
                },
            }

    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Método no soportado: {method}"}}
