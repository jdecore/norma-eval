# NormaEval

MVP funcional de **screening con modelo de decisión local ($\le$500M, `vllm-sr/vela3.1-fast`)**, **citas RAG verificables subrayadas en fuente** y **simulador de ahorro de costos de LLM** (23 $\rightarrow$ 75 municipios).

## Estructura
- `backend/`: API real en **Python + FastAPI** (`/api/health`, `/api/evaluate`), tests en `pytest` y `Dockerfile` listo para desplegar gratis en **Hugging Face Spaces (CPU 16 GB RAM)**.
- `frontend/`: Aplicación en **TypeScript + React + Tailwind v4**, tests en `Vitest`, vista `HUMAN | AGENT`, `/llms.txt` y configuración para **Cloudflare Workers**.

## Ejecutar local
```bash
# Backend (Python + FastAPI)
cd backend
pip install -r requirements.txt
pytest
uvicorn main:app --reload --port 7860

# Frontend (TypeScript + React)
cd frontend
npm install
npm test
npm run dev
```
