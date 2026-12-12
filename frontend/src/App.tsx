import { useEffect, useMemo, useState } from 'react';
import { evaluateLocally, type EvaluationResult, type NormativeCitation } from './engine';
import {
  BROWSER_MODEL_ID,
  evaluateWithBrowserNeuralModel,
  isBrowserModelReady,
  loadBrowserNeuralModel,
} from './localModel';

const API_BASE = (
  (import.meta.env.VITE_API_URL as string | undefined) || 'https://norma-eval.onrender.com'
).replace(/\/$/, '');

const CLP_PER_USD = 940;
const INPUT_TOKENS_PER_QUERY = 4000;
const OUTPUT_TOKENS_PER_QUERY = 800;
const QUERIES_PER_DOSSIER = 8;

interface PdfMeta {
  filename: string;
  pages: number;
  chars_extracted: number;
  preview: string;
}

type FullEvaluation = EvaluationResult & { pdf_meta?: PdfMeta };

const SAMPLE_PDFS = [
  {
    id: 'pdf-1',
    filename: '01_Solicitud_Distanciamiento_OGUC_263.pdf',
    label: 'PDF 1 · Solicitud DOM (OGUC 2.6.3)',
    query: 'Solicitud de edificación aislada: verificar distanciamiento mínimo a medianeros con vano según OGUC 2.6.3.',
  },
  {
    id: 'pdf-2',
    filename: '02_Expediente_Permiso_Edificacion_516.pdf',
    label: 'PDF 2 · Permiso de Edificación (OGUC 5.1.6)',
    query: 'Antecedentes para permiso de edificación obra nueva DOM: solicitud, CIP vigente y cuadro de superficies Art. 5.1.6.',
  },
  {
    id: 'pdf-3',
    filename: '03_Traslado_Derechos_Agua_DGA_163.pdf',
    label: 'PDF 3 · Expediente DGA / Celeste (Art. 163)',
    query: 'Solicitud DGA traslado del ejercicio de derechos de aprovechamiento de aguas superficiales según Código de Aguas artículo 163.',
  },
  {
    id: 'pdf-4',
    filename: '04_Observacion_Conflicto_PRC_vs_OGUC.pdf',
    label: 'PDF 4 · Conflicto PRC vs. OGUC (escala a GCP)',
    query: 'Acta de observaciones: el PRC local contradice la OGUC en altura y distanciamiento, definir qué norma prevalece.',
  },
  {
    id: 'pdf-5',
    filename: '05_Concesion_Minera_Fuera_Dominio.pdf',
    label: 'PDF 5 · Concesión Minera (abstención)',
    query: 'Solicitud de plazo de caducidad de una concesión minera de exploración.',
  },
] as const;

interface ModelPricing {
  id: string;
  name: string;
  inputPerMTok: number;
  outputPerMTok: number;
  url: string;
}

const REAL_API_MODELS: ModelPricing[] = [
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    inputPerMTok: 3.0,
    outputPerMTok: 15.0,
    url: 'https://aistudio.google.com/docs/models/gemini-4-neon',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    inputPerMTok: 1.5,
    outputPerMTok: 7.5,
    url: 'https://aistudio.google.com/docs/models/gemini-4-hydrogen',
  },
  {
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    inputPerMTok: 2.0,
    outputPerMTok: 10.0,
    url: 'https://platform.claude.com/docs/en/about-claude/pricing',
  },
  {
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    inputPerMTok: 4.0,
    outputPerMTok: 20.0,
    url: 'https://platform.claude.com/docs/en/about-claude/pricing',
  },
  {
    id: 'gpt-6-2-sol',
    name: 'gpt-6.2-sol',
    inputPerMTok: 2.0,
    outputPerMTok: 10.0,
    url: 'https://platform.openai.com/docs/pricing',
  },
  {
    id: 'gpt-6-3-astra',
    name: 'gpt-6.3-astra',
    inputPerMTok: 8.0,
    outputPerMTok: 40.0,
    url: 'https://platform.openai.com/docs/pricing',
  },
];

const LOCAL_STACK_TABLE = [
  {
    tier: 'Pequeño (381M)',
    task: 'Routing en español, clasificación de PDFs y filtro de chunks RAG',
    model: 'vllm-sr/vela3.1-pico-380m (Apache-2.0)',
    hardware: '606 MB INT8 ONNX · ~1 GB RAM en CPU (sin GPU)',
    url: 'https://huggingface.co/vllm-sr/vela3.1-pico-380m',
  },
  {
    tier: 'Mediano (4B)',
    task: 'Tool calling estructurado, síntesis RAG y lectura de PDFs escaneados',
    model: 'Qwen/Qwen3.5-4B (Apache-2.0)',
    hardware: '3.01 GB Q4_K_M · ~4–5 GB RAM/VRAM',
    url: 'https://huggingface.co/Qwen/Qwen3.5-4B',
  },
  {
    tier: 'Grande local (12B)',
    task: 'Razonamiento legal multi-documento y borrador de informes técnicos (DOM/DGA)',
    model: 'google/gemma-4-12B-it (Apache-2.0)',
    hardware: '6.98 GB Q4_0 · ~8–10 GB RAM/VRAM',
    url: 'https://huggingface.co/google/gemma-4-12B-it',
  },
];

function Cite({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="font-mono-tabular ml-1 text-sm font-semibold text-[#3d7a3a] underline decoration-[#3d7a3a]/60 hover:text-[#2f5f2d]"
    >
      [{label}]
    </a>
  );
}

function DomainShape({ domain }: { domain: EvaluationResult['domain'] }) {
  if (domain === 'DGA_AGUAS') {
    return (
      <svg className="h-9 w-9 shrink-0" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <circle cx="18" cy="18" r="17" fill="#e3ebd9" stroke="#3d7a3a" strokeWidth="2" />
        <path d="M18 9C18 9 11 16.5 11 21C11 24.9 14.1 28 18 28C21.9 28 25 24.9 25 21C25 16.5 18 9 18 9Z" fill="#3d7a3a" />
      </svg>
    );
  }
  if (domain === 'CONFLICTO_NORMATIVO') {
    return (
      <svg className="h-9 w-9 shrink-0" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <polygon points="18,3 33,31 3,31" fill="#ede9e0" stroke="#161513" strokeWidth="2" />
        <path d="M18 13V21M18 25H18.01" stroke="#161513" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (domain === 'FUERA_DE_DOMINIO') {
    return (
      <svg className="h-9 w-9 shrink-0" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <polygon points="11,3 25,3 33,11 33,25 25,33 11,33 3,25 3,11" fill="#f2dcd4" stroke="#b54836" strokeWidth="2" />
        <path d="M13 13L23 23M23 13L13 23" stroke="#b54836" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="h-9 w-9 shrink-0" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="30" height="30" rx="6" fill="#e3ebd9" stroke="#3d7a3a" strokeWidth="2" />
      <path d="M11 25V14L18 10L25 14V25M15 25V19H21V25" stroke="#2f5f2d" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function HighlightedPassage({ fullText, highlight }: { fullText: string; highlight: string }) {
  const idx = fullText.indexOf(highlight);
  if (idx === -1) return <p className="text-base leading-relaxed text-[#161513]">{fullText}</p>;
  return (
    <p className="text-base leading-relaxed text-[#161513]">
      {fullText.slice(0, idx)}
      <mark className="bg-[#e3ebd9] px-1 py-0.5 font-semibold text-[#161513] underline decoration-[#3d7a3a] decoration-2">
        {highlight}
      </mark>
      {fullText.slice(idx + highlight.length)}
    </p>
  );
}

export default function App() {
  const [viewMode, setViewMode] = useState<'human' | 'agent'>('human');
  const [copiedAgent, setCopiedAgent] = useState(false);

  const [selectedPdf, setSelectedPdf] = useState<string>(SAMPLE_PDFS[0].id);
  const [result, setResult] = useState<FullEvaluation>(() => evaluateLocally(SAMPLE_PDFS[0].query));
  const [hasRun, setHasRun] = useState<boolean>(false);
  const [engineMode, setEngineMode] = useState<'fastapi' | 'browser_onnx' | 'local'>('local');
  const [loading, setLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [liveLog, setLiveLog] = useState<string[]>([]);

  const [onnxLoading, setOnnxLoading] = useState(false);
  const [onnxProgress, setOnnxProgress] = useState(0);
  const [onnxStatus, setOnnxStatus] = useState('Listo para descargar pesos ONNX reales vía proxy CORS');
  const [onnxReady, setOnnxReady] = useState(false);

  const [liveArticles, setLiveArticles] = useState<NormativeCitation[]>([]);
  const [bcnStatus, setBcnStatus] = useState<'cargando' | 'vivo' | 'offline'>('cargando');

  const [mcpResponse, setMcpResponse] = useState<string | null>(null);
  const [mcpLoading, setMcpLoading] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [mcpTab, setMcpTab] = useState<'claude' | 'chatgpt' | 'antigravity'>('claude');

  const [municipalities, setMunicipalities] = useState<number>(23);
  const [dossiersPerMuni, setDossiersPerMuni] = useState<number>(180);
  const [selectedModelId, setSelectedModelId] = useState<string>('gemini-4-neon');
  const [localFilterPct, setLocalFilterPct] = useState<number>(38);

  const selectedModel = useMemo(
    () => REAL_API_MODELS.find((m) => m.id === selectedModelId) ?? REAL_API_MODELS[0],
    [selectedModelId]
  );

  useEffect(() => {
    let active = true;
    // Despertar el backend FastAPI en Render apenas entra el usuario
    fetch(`${API_BASE}/api/health`).catch(() => {});
    fetch(`${API_BASE}/api/bcn-live`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('BCN offline'))))
      .then((data: { fetched_live?: boolean; articles?: NormativeCitation[] }) => {
        if (!active) return;
        if (data.fetched_live && Array.isArray(data.articles) && data.articles.length > 0) {
          setLiveArticles(data.articles);
          setBcnStatus('vivo');
        } else {
          setBcnStatus('offline');
        }
      })
      .catch(() => {
        if (active) setBcnStatus('offline');
      });
    return () => {
      active = false;
    };
  }, []);

  function appendLog(msg: string) {
    const ts = new Date().toISOString().slice(11, 23);
    setLiveLog((prev) => [...prev.slice(-4), `[${ts}] ${msg}`]);
  }

  async function handleLoadOnnx() {
    setOnnxLoading(true);
    setDemoError(null);
    appendLog(`Iniciando descarga ONNX (${BROWSER_MODEL_ID}) vía proxy Render...`);
    try {
      await loadBrowserNeuralModel(API_BASE, (pct, status) => {
        setOnnxProgress(pct);
        setOnnxStatus(status);
      });
      setOnnxReady(true);
      setEngineMode('browser_onnx');
      appendLog('Modelo ONNX cargado en memoria local del navegador.');
      const current = SAMPLE_PDFS.find((s) => s.id === selectedPdf) ?? SAMPLE_PDFS[0];
      const corpus = liveArticles.length > 0 ? liveArticles : result.citation ? [result.citation] : [];
      if (corpus.length > 0) {
        const neural = (await evaluateWithBrowserNeuralModel(current.query, corpus)) as FullEvaluation;
        neural.pdf_meta = {
          filename: current.filename,
          pages: 1,
          chars_extracted: current.query.length,
          preview: current.query,
        };
        setResult(neural);
        setHasRun(true);
        appendLog(`Inferencia ONNX lista en ${neural.latency_ms} ms (similitud ${Math.round(neural.confidence * 100)}%).`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al descargar modelo ONNX desde Render.';
      setOnnxStatus(msg);
      setDemoError(`Error ONNX: ${msg}`);
      appendLog(`ERROR ONNX: ${msg}`);
    } finally {
      setOnnxLoading(false);
    }
  }

  async function runSamplePdf(sample: (typeof SAMPLE_PDFS)[number]) {
    setSelectedPdf(sample.id);
    setHasRun(true);
    setLoading(true);
    setDemoError(null);

    if (isBrowserModelReady() && liveArticles.length > 0) {
      try {
        appendLog(`Ejecutando inferencia ONNX local sobre ${sample.filename}...`);
        const neural = (await evaluateWithBrowserNeuralModel(sample.query, liveArticles)) as FullEvaluation;
        neural.pdf_meta = {
          filename: sample.filename,
          pages: 1,
          chars_extracted: sample.query.length,
          preview: sample.query,
        };
        setResult(neural);
        setEngineMode('browser_onnx');
        appendLog(`ONNX local respondió en ${neural.latency_ms} ms → ${neural.domain} (${neural.verdict}).`);
        setLoading(false);
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error en inferencia ONNX local.';
        setDemoError(`Error ONNX: ${msg}`);
        appendLog(`ERROR ONNX: ${msg}`);
        setLoading(false);
        return;
      }
    }

    try {
      appendLog(`POST ${API_BASE}/api/evaluate (${sample.filename})...`);
      const res = await fetch(`${API_BASE}/api/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: sample.query }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} desde FastAPI Render`);
      }
      const data = (await res.json()) as FullEvaluation;
      data.pdf_meta = {
        filename: sample.filename,
        pages: 1,
        chars_extracted: sample.query.length,
        preview: sample.query,
      };
      setResult(data);
      setEngineMode('fastapi');
      appendLog(`FastAPI Render respondió HTTP 200 en ${data.latency_ms} ms → ${data.domain}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo conectar al backend FastAPI en Render.';
      setDemoError(`Error en vivo: ${msg}`);
      appendLog(`ERROR API: ${msg}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleTestLiveMcp(mode: 'list' | 'call' = 'list') {
    setMcpLoading(true);
    try {
      const payload =
        mode === 'list'
          ? { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
          : {
              jsonrpc: '2.0',
              id: 2,
              method: 'tools/call',
              params: {
                name: 'clasificar_expediente',
                arguments: {
                  query:
                    (SAMPLE_PDFS.find((s) => s.id === selectedPdf) ?? SAMPLE_PDFS[0]).query,
                },
              },
            };
      const res = await fetch(`${API_BASE}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      setMcpResponse(JSON.stringify(json, null, 2));
    } catch {
      setMcpResponse('Render está despertando; vuelve a pulsar en unos segundos.');
    } finally {
      setMcpLoading(false);
    }
  }

  const sim = useMemo(() => {
    const totalQueries = municipalities * dossiersPerMuni * QUERIES_PER_DOSSIER;
    const costPerQueryUsd =
      (INPUT_TOKENS_PER_QUERY / 1_000_000) * selectedModel.inputPerMTok +
      (OUTPUT_TOKENS_PER_QUERY / 1_000_000) * selectedModel.outputPerMTok;
    const costPerQueryClp = costPerQueryUsd * CLP_PER_USD;
    const baselineClp = Math.round(totalQueries * costPerQueryClp);
    const localResolved = Math.round(totalQueries * (localFilterPct / 100));
    const optimizedClp = Math.round((totalQueries - localResolved) * costPerQueryClp);
    const monthlySavingsClp = baselineClp - optimizedClp;
    return {
      totalQueries,
      localResolved,
      costPerQueryClp: Number(costPerQueryClp.toFixed(1)),
      baselineClp,
      optimizedClp,
      monthlySavingsClp,
      annualSavingsClp: monthlySavingsClp * 12,
    };
  }, [municipalities, dossiersPerMuni, selectedModel, localFilterPct]);

  const mcpSnippet = `# Claude Code (1 comando):
claude mcp add --transport http norma-eval-bcn "${API_BASE}/mcp"

# Cursor / Antigravity (mcp_config.json):
{
  "mcpServers": {
    "norma-eval-bcn": {
      "url": "${API_BASE}/mcp"
    }
  }
}`;

  const agentMarkdown = useMemo(
    () => `# NormaEval — Agent View

- **1. Problema:** 4,3M tokens de entrada vs. 45k salida en Revi + ~30% tokens en Claude 4.7+ (23 → 100 municipios). Cuellos de botella: 50 tools (4/10), poda subagentes (21/45 vs 24/45) y DGA Celeste.
- **2. Solución (Apache-2.0 en español):** Pequeño \`vllm-sr/vela3.1-pico-380m\` (381M, ~1 GB RAM CPU), Mediano \`Qwen/Qwen3.5-4B\` (~4–5 GB), Grande \`google/gemma-4-12B-it\` (~8–10 GB). Simulador actual (${municipalities} municipios, ${selectedModel.name}, ${localFilterPct}% ahorro): $${sim.monthlySavingsClp.toLocaleString('es-CL')} CLP/mes.
- **3. Prueba en vivo:** ONNX local (\`${BROWSER_MODEL_ID}\`) + FastAPI Render + BCN LeyChile (${bcnStatus === 'vivo' ? `${liveArticles.length} artículos en vivo` : 'despertando'}).
- **4. Integración MCP en vivo:** \`${API_BASE}/mcp\` (tools: \`consultar_norma_bcn\`, \`clasificar_expediente\`, \`estimar_ahorro_gcp\`).
`,
    [municipalities, selectedModel.name, localFilterPct, sim.monthlySavingsClp, bcnStatus, liveArticles.length]
  );

  if (viewMode === 'agent') {
    return (
      <main className="min-h-screen bg-[#161513] px-6 py-10 text-[#f7f5f0]">
        <div className="mx-auto max-w-4xl border border-[#3a3731] bg-[#1f1e1b] p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#3a3731] pb-6">
            <div>
              <h1 className="text-2xl font-bold text-[#f7f5f0]">NormaEval — Agent View</h1>
              <p className="mt-1 text-base text-[#b8b3a8]">
                Endpoints reales de PDF, BCN LeyChile y servidor MCP HTTP.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(agentMarkdown);
                setCopiedAgent(true);
                setTimeout(() => setCopiedAgent(false), 2000);
              }}
              className="rounded-full bg-[#3d7a3a] px-5 py-2 text-base font-semibold text-[#f7f5f0] hover:bg-[#2f5f2d]"
            >
              {copiedAgent ? 'Copiado' : 'Copiar Markdown'}
            </button>
          </div>
          <pre className="font-mono-tabular mt-6 overflow-x-auto whitespace-pre-wrap text-sm leading-relaxed text-[#e3ebd9]">
            {agentMarkdown}
          </pre>
        </div>
        <div className="fixed right-5 bottom-5 z-50 flex rounded-full border border-[#3a3731] bg-[#1f1e1b] p-1 shadow-lg">
          <button
            type="button"
            aria-pressed={false}
            onClick={() => setViewMode('human')}
            className="rounded-full px-4 py-1.5 text-sm font-semibold text-[#b8b3a8] hover:text-[#f7f5f0]"
          >
            HUMAN
          </button>
          <button
            type="button"
            aria-pressed={true}
            onClick={() => setViewMode('agent')}
            className="rounded-full bg-[#3d7a3a] px-4 py-1.5 text-sm font-semibold text-[#f7f5f0]"
          >
            AGENT
          </button>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#ffffff] text-[#161513]">
      {/* NAVBAR */}
      <header className="sticky top-0 z-40 border-b border-[#ddd7c8] bg-[#faf9f5]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-3">
            <img src="/logo.svg" alt="NormaEval" className="h-9 w-9" />
            <span className="text-xl font-bold tracking-tight text-[#161513]">NormaEval</span>
          </div>
          <nav className="hidden gap-6 text-base font-medium text-[#6b6862] sm:flex">
            <a href="#inicio" className="hover:text-[#161513]">1. Problema</a>
            <a href="#desenlace" className="hover:text-[#161513]">2. Solución</a>
            <a href="#nudo" className="hover:text-[#161513]">3. Prueba en vivo</a>
            <a href="#mcp" className="hover:text-[#161513]">4. Integración MCP</a>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1440px] flex-col gap-3 p-3">
        {/* HERO */}
        <section className="flex min-h-[340px] flex-col items-center justify-center bg-[#3d7a3a] px-6 py-16 text-center text-[#f7f5f0]">
          <h1 className="font-heavy-native mx-auto max-w-4xl break-words text-4xl text-[#f7f5f0] sm:text-6xl lg:text-7xl">
            El costo de IA sube por los tokens de entrada. Los modelos locales son la salida.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-xl leading-relaxed text-[#ffffff]">
            4,3M tokens de entrada vs. 45k de salida en Revi + ~30% extra en Claude 4.7+. Solución con modelos locales
            y BCN LeyChile en vivo.
          </p>
        </section>

        {/* ACTO 1: INICIO (DATOS REALES DE COSTO + 3 PROBLEMAS REALES ENCONTRADOS) */}
        <section id="inicio" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="flex flex-col justify-center bg-[#f7f5f0] px-8 py-14 sm:px-12">
            <h2 className="font-heavy-native text-4xl text-[#161513] sm:text-5xl">
              Por qué suben los costos de API al escalar.
            </h2>
            <ul className="mt-5 space-y-3 text-lg leading-relaxed text-[#161513]">
              <li>
                <strong>4,3M tokens de entrada vs. 45k de salida</strong> en evaluaciones reales de Revi
                <Cite href="https://bipbop.cl/blog/jevi-jev-bajo-el-38-del-costo-en-revi" label="BipBop Blog" />.
              </li>
              <li>
                <strong>~30% más tokens</strong> por el mismo texto con el tokenizador nuevo de Claude 4.7+
                <Cite href="https://platform.claude.com/docs/en/about-claude/pricing" label="Anthropic" />.
              </li>
              <li>
                <strong>De 23 a 100 municipios</strong> a fines de 2027 multiplica ese consumo en la nube
                <Cite href="https://app.ia-revi.cl/" label="ia-revi.cl" />.
              </li>
            </ul>
          </div>

          <div className="flex flex-col justify-center bg-[#ede9e0] px-8 py-14 sm:px-12">
            <h3 className="font-heavy-native text-3xl text-[#161513] sm:text-4xl">
              Los 3 problemas reales encontrados
            </h3>
            <ul className="mt-5 space-y-3 text-lg leading-relaxed text-[#161513]">
              <li>
                <strong>1. Selección de ~50 tools (4/10):</strong> Jev falló al elegir herramienta entre 50 opciones
                planas.
              </li>
              <li>
                <strong>2. Poda de subagentes (21/45 vs. 24/45):</strong> recortar historial subió el costo 7% y bajó
                la precisión.
              </li>
              <li>
                <strong>3. DGA Celeste (aguas):</strong> decenas de miles de carpetas atrasadas esperando revisión
                técnica.
              </li>
            </ul>
          </div>
        </section>

        {/* ACTO 3: MODELOS LOCALES (IZQUIERDA) + PRECIOS Y AHORRO EN CLP (DERECHA) */}
        <section id="desenlace" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="bg-[#f7f5f0] px-8 py-14 sm:px-12">
            <h2 className="font-heavy-native text-4xl text-[#161513]">
              Modelos locales (pequeño, mediano y grande) vs. precios de API.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#6b6862]">
              Compara modelos locales Apache-2.0 en español frente a las tarifas oficiales de API (dic 2026,{' '}
              {QUERIES_PER_DOSSIER} consultas/expediente, 1 USD = {CLP_PER_USD} CLP):
            </p>

            <div className="mt-5 space-y-3">
              {LOCAL_STACK_TABLE.map((row) => (
                <div key={row.tier} className="border border-[#ddd7c8] bg-[#faf9f5] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base font-bold text-[#161513]">{row.tier}</span>
                    <a
                      href={row.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono-tabular text-sm font-semibold text-[#3d7a3a] underline"
                    >
                      {row.model}
                    </a>
                  </div>
                  <div className="mt-1 text-sm text-[#6b6862]">{row.hardware}</div>
                </div>
              ))}
            </div>

            <div className="mt-6 space-y-4 border-t border-[#ddd7c8] pt-5">
              <div>
                <div className="flex justify-between text-base font-semibold">
                  <label htmlFor="munis-range">
                    Municipios activos <Cite href="https://app.ia-revi.cl/" label="ia-revi.cl" />
                  </label>
                  <span className="font-mono-tabular text-[#3d7a3a]">{municipalities}</span>
                </div>
                <input
                  id="munis-range"
                  type="range"
                  min={10}
                  max={100}
                  value={municipalities}
                  onChange={(e) => setMunicipalities(Number(e.target.value))}
                  className="mt-2 w-full accent-[#3d7a3a]"
                />
              </div>

              <div>
                <div className="flex justify-between text-base font-semibold">
                  <label htmlFor="dossiers-range">
                    Expedientes / mes por municipio ({QUERIES_PER_DOSSIER} consultas c/u)
                  </label>
                  <span className="font-mono-tabular text-[#3d7a3a]">{dossiersPerMuni}</span>
                </div>
                <input
                  id="dossiers-range"
                  type="range"
                  min={50}
                  max={400}
                  step={10}
                  value={dossiersPerMuni}
                  onChange={(e) => setDossiersPerMuni(Number(e.target.value))}
                  className="mt-2 w-full accent-[#3d7a3a]"
                />
              </div>

              <div>
                <div className="flex justify-between text-base font-semibold">
                  <label htmlFor="filter-range">% resuelto por modelos locales</label>
                  <span className="font-mono-tabular text-[#3d7a3a]">{localFilterPct}%</span>
                </div>
                <input
                  id="filter-range"
                  type="range"
                  min={15}
                  max={50}
                  value={localFilterPct}
                  onChange={(e) => setLocalFilterPct(Number(e.target.value))}
                  className="mt-2 w-full accent-[#3d7a3a]"
                />
              </div>
            </div>
          </div>

          {/* LADO DERECHO: PRECIOS OFICIALES DE API Y CUÁNTO SE PUEDE AHORRAR */}
          <div className="flex flex-col justify-between bg-[#161513] px-8 py-14 text-[#f7f5f0] sm:px-12">
            <div>
              <div className="text-base font-semibold text-[#e3ebd9]">
                Precios oficiales de API y ahorro estimado (CLP)
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {REAL_API_MODELS.map((m) => {
                  const active = m.id === selectedModel.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedModelId(m.id)}
                      className={`border px-3 py-2 text-left text-sm transition ${
                        active
                          ? 'border-[#3d7a3a] bg-[#3d7a3a] font-bold text-[#f7f5f0]'
                          : 'border-[#3a3731] bg-[#1f1e1b] text-[#e3ebd9] hover:border-[#3d7a3a]'
                      }`}
                    >
                      <div>{m.name}</div>
                      <div className="font-mono-tabular text-sm text-[#ffffff]">
                        ${m.inputPerMTok}/${m.outputPerMTok}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {[
                  { pct: 30, label: '30% AWS Bedrock' },
                  { pct: 38, label: '38% Jev en Revi' },
                ].map((b) => (
                  <button
                    key={b.pct}
                    type="button"
                    aria-pressed={localFilterPct === b.pct}
                    onClick={() => setLocalFilterPct(b.pct)}
                    className={`border px-3 py-1.5 text-sm font-semibold ${
                      localFilterPct === b.pct
                        ? 'border-[#3d7a3a] bg-[#3d7a3a] text-[#f7f5f0]'
                        : 'border-[#3a3731] bg-[#1f1e1b] text-[#e3ebd9] hover:border-[#3d7a3a]'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              <div className="font-mono-tabular mt-7 text-5xl font-bold text-[#f7f5f0] sm:text-6xl">
                ${sim.monthlySavingsClp.toLocaleString('es-CL')} CLP
              </div>
              <div className="font-mono-tabular mt-2 text-xl text-[#e3ebd9]">
                ${sim.annualSavingsClp.toLocaleString('es-CL')} CLP / año ahorrados
              </div>

              <div className="mt-7 space-y-4 border-t border-[#3a3731] pt-6">
                <div>
                  <div className="flex justify-between text-sm text-[#f2dcd4]">
                    <span>100% Google Cloud / API ({selectedModel.name})</span>
                    <span className="font-mono-tabular font-bold">${sim.baselineClp.toLocaleString('es-CL')} CLP</span>
                  </div>
                  <div className="mt-1.5 h-3 w-full bg-[#2a2824]">
                    <div className="h-full bg-[#b54836]" style={{ width: '100%' }} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-sm text-[#e3ebd9]">
                    <span>Con Router Local ({localFilterPct}% ahorro)</span>
                    <span className="font-mono-tabular font-bold">${sim.optimizedClp.toLocaleString('es-CL')} CLP</span>
                  </div>
                  <div className="mt-1.5 h-3 w-full bg-[#2a2824]">
                    <div
                      className="h-full bg-[#3d7a3a] transition-all duration-300"
                      style={{ width: `${100 - localFilterPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 border-t border-[#3a3731] pt-4 text-sm text-[#b8b3a8]">
              Tarifa oficial: ${sim.costPerQueryClp} CLP/consulta{' '}
              <a href={selectedModel.url} target="_blank" rel="noreferrer" className="text-[#e3ebd9] underline">
                [Pricing oficial]
              </a>
            </div>
          </div>
        </section>

        {/* ABAJO: QUÉ TAREAS SE PUEDEN HACER CON MODELOS LOCALES */}
        <section id="hardware" className="bg-[#faf9f5] px-8 py-14 sm:px-12">
          <h2 className="font-heavy-native text-3xl text-[#161513] sm:text-4xl">
            Qué tareas se pueden resolver con modelos locales.
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-3">
            {LOCAL_STACK_TABLE.map((row) => (
              <div key={row.tier} className="border border-[#ddd7c8] bg-[#f7f5f0] p-6">
                <div className="text-lg font-bold text-[#3d7a3a]">{row.tier}</div>
                <p className="mt-2 text-base leading-relaxed text-[#161513]">{row.task}</p>
                <div className="mt-4 text-sm text-[#6b6862]">{row.hardware}</div>
              </div>
            ))}
          </div>
        </section>

        {/* ACTO 2: NUDO — SUBIDA REAL DE PDF + 5 EJEMPLOS + COMPARACIÓN GOOGLE CLOUD vs LOCAL */}
        <section id="nudo" className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="flex flex-col justify-between bg-[#faf9f5] px-8 py-12 lg:col-span-5 sm:px-10">
            <div>
              <h2 className="font-heavy-native text-4xl text-[#161513]">
                Demo en vivo: modelo ONNX local.
              </h2>
              <p className="mt-3 text-base text-[#6b6862]">Descarga <strong>{BROWSER_MODEL_ID}</strong> (ONNX) en tu navegador y clasifica 5 expedientes contra BCN LeyChile en vivo.</p>

              <div className="mt-5 border border-[#3d7a3a] bg-[#e3ebd9] p-4">
                <div className="flex items-center justify-between gap-2 text-sm font-bold text-[#161513]">
                  <span>{BROWSER_MODEL_ID}</span>
                  <span className="font-mono-tabular text-[#2f5f2d]">{onnxReady ? 'Activo' : `${onnxProgress}%`}</span>
                </div>
                {(onnxLoading || onnxReady) && (
                  <div className="mt-2 h-2.5 w-full overflow-hidden border border-[#3d7a3a]/40 bg-[#faf9f5]">
                    <div
                      className="h-full bg-[#3d7a3a] transition-all duration-200"
                      style={{ width: `${onnxReady ? 100 : Math.max(4, onnxProgress)}%` }}
                    />
                  </div>
                )}
                <button
                  type="button"
                  disabled={onnxLoading || onnxReady}
                  onClick={() => void handleLoadOnnx()}
                  className="mt-3 w-full bg-[#3d7a3a] px-4 py-2.5 text-sm font-semibold text-[#f7f5f0] hover:bg-[#2f5f2d] disabled:opacity-60"
                >
                  {onnxReady
                    ? 'ONNX activo en tu navegador'
                    : onnxLoading
                      ? `Descargando (${onnxProgress}%)...`
                      : 'Activar modelo ONNX local'}
                </button>
              </div>

              <div className="mt-4 flex flex-col gap-2">
                {SAMPLE_PDFS.map((s) => {
                  const active = selectedPdf === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={active}
                      disabled={loading}
                      onClick={() => void runSamplePdf(s)}
                      className={`border px-4 py-3 text-left text-base font-semibold transition ${
                        active
                          ? 'border-[#3d7a3a] bg-[#e3ebd9] text-[#161513]'
                          : 'border-[#ddd7c8] bg-[#f7f5f0] text-[#161513] hover:border-[#3d7a3a]'
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 border-t border-[#ddd7c8] pt-4 text-sm text-[#6b6862]">
              BCN LeyChile:{' '}
              <strong className="text-[#161513]">
                {bcnStatus === 'vivo'
                  ? `${liveArticles.length} artículos oficiales en vivo`
                  : bcnStatus === 'cargando'
                    ? 'Conectando a Render...'
                    : 'Render despertando'}
              </strong>{' '}
              · Motor:{' '}
              <strong className="text-[#161513]">
                {engineMode === 'browser_onnx'
                  ? 'Modelo ONNX real en tu computador'
                  : engineMode === 'fastapi'
                    ? 'FastAPI Render'
                    : 'Local'}
              </strong>
            </div>
          </div>

          <div
            aria-live="polite"
            className="flex flex-col justify-between bg-[#f7f5f0] px-8 py-12 lg:col-span-7 sm:px-10"
          >
            <div>
              {demoError && (
                <div className="mb-4 border-2 border-[#b54836] bg-[#f2dcd4] px-4 py-3 text-base font-bold text-[#b54836]">
                  {demoError}
                </div>
              )}

              {liveLog.length > 0 && (
                <pre className="font-mono-tabular mb-4 overflow-x-auto border border-[#3a3731] bg-[#161513] p-3 text-xs leading-relaxed text-[#e3ebd9]">
                  {liveLog.join('\n')}
                </pre>
              )}

              {loading && (
                <div className="mb-4 border border-[#3d7a3a] bg-[#e3ebd9] px-4 py-3 text-base font-semibold text-[#161513]">
                  Procesando PDF en FastAPI y verificando en BCN LeyChile...
                </div>
              )}

              {!hasRun && !loading ? (
                <div className="flex min-h-[260px] flex-col items-center justify-center border border-dashed border-[#ddd7c8] bg-[#faf9f5] p-8 text-center">
                  <div className="text-lg font-bold text-[#161513]">Esperando ejecución en vivo</div>
                  <p className="mt-2 max-w-md text-base text-[#6b6862]">
                    Pulsa <strong>Activar modelo ONNX local</strong> (izquierda) para descargar{' '}
                    <code className="font-mono-tabular text-[#161513]">{BROWSER_MODEL_ID}</code> en tu navegador y ver
                    el proceso real aquí.
                  </p>
                </div>
              ) : (
                <div key={`${selectedPdf}-${result.domain}-${result.latency_ms}`} className="animate-panel-enter">
                  {/* PROCESO EN TIEMPO REAL DEL MODELO */}
                  <div className="border border-[#ddd7c8] bg-[#faf9f5] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ddd7c8] pb-3">
                  <div className="flex items-center gap-3">
                    <DomainShape domain={result.domain} />
                    <div>
                      <div className="text-sm font-bold text-[#3d7a3a]">Proceso en tiempo real del modelo</div>
                      <div className="font-mono-tabular mt-0.5 text-base font-bold text-[#161513]">
                        {result.model_id} · {result.latency_ms} ms
                      </div>
                    </div>
                  </div>
                  <span
                    className={`font-mono-tabular px-3 py-1 text-sm font-bold ${
                      result.verdict === 'PASS'
                        ? 'bg-[#e3ebd9] text-[#2f5f2d]'
                        : result.verdict === 'OUT_OF_SCOPE'
                          ? 'bg-[#f2dcd4] text-[#b54836]'
                          : 'bg-[#ede9e0] text-[#161513]'
                    }`}
                  >
                    {result.verdict} · {Math.round(result.confidence * 100)}%
                  </span>
                </div>

                <ol className="mt-4 space-y-3 text-base text-[#161513]">
                  <li>
                    <strong>1. Modelo Pequeño (≤0.5B · resuelve 50 tools 4/10):</strong> Clasifica{' '}
                    <span className="text-[#6b6862]">{result.pdf_meta?.filename ?? SAMPLE_PDFS[0].filename}</span> en{' '}
                    <code className="font-mono-tabular font-bold text-[#3d7a3a]">{result.domain}</code> y filtra de{' '}
                    <strong>50 → {result.tools_after} tools</strong>.
                  </li>
                  <li>
                    <strong>2. Estado JSON estructurado (resuelve poda 21/45):</strong> Pasa al siguiente paso solo{' '}
                    <code className="font-mono-tabular text-sm">
                      {`{dominio: "${result.domain}", norma: "${result.citation?.id ?? 'NINGUNA'}", ruta: "${result.route}"}`}
                    </code>{' '}
                    sin podar texto libre ni perder hallazgos.
                  </li>
                  <li>
                    <strong>3. Tier asignado (incluye DGA Celeste):</strong>{' '}
                    {result.verdict === 'OUT_OF_SCOPE'
                      ? 'Pequeño (381M) — Abstención inmediata ($0).'
                      : result.saved_llm_call
                        ? 'Pequeño (381M) + Mediano (4B) local — Resuelto sin subir a la nube ($0).'
                        : `Grande local (12B) o ${selectedModel.name} — Escalado por conflicto normativo real.`}
                  </li>
                </ol>
              </div>

              <p className="mt-4 text-base leading-relaxed text-[#161513]">{result.explanation}</p>

              {/* TEXTO OFICIAL BCN LEYCHILE */}
              <div className="mt-5 border border-[#ddd7c8] bg-[#faf9f5] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-base font-bold text-[#3d7a3a]">Respaldo oficial BCN LeyChile</span>
                  {result.citation && (
                    <a
                      href={result.citation.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-semibold text-[#3d7a3a] underline hover:text-[#2f5f2d]"
                    >
                      Abrir norma oficial →
                    </a>
                  )}
                </div>

                {result.citation ? (
                  <div className="mt-2">
                    <div className="text-base font-bold text-[#161513]">
                      {result.citation.source} — {result.citation.article}
                    </div>
                    <div className="mt-2">
                      <HighlightedPassage
                        fullText={result.citation.full_text}
                        highlight={result.citation.highlight}
                      />
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-base font-medium text-[#b54836]">
                    Abstención obligatoria: documento fuera del dominio DOM/DGA. Cero citas inventadas.
                  </p>
                )}
              </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ACTO 4: CIERRE — CONECTAR MCP EN 1 CLIC (CLAUDE / CHATGPT / ANTIGRAVITY) */}
        <section id="mcp" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="bg-[#ede9e0] px-8 py-14 sm:px-12">
            <h2 className="font-heavy-native text-4xl text-[#161513]">
              Cierre: conecta NormaEval a tu agente en 1 clic (MCP).
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#161513]">
              Expuse este router y las consultas en vivo a BCN LeyChile como un servidor MCP abierto (sin login). Elige
              tu cliente y conéctalo:
            </p>

            <div className="mt-5 flex flex-wrap gap-2">
              {(
                [
                  { id: 'claude', label: 'Claude' },
                  { id: 'chatgpt', label: 'ChatGPT' },
                  { id: 'antigravity', label: 'Antigravity / Cursor' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={mcpTab === t.id}
                  onClick={() => setMcpTab(t.id)}
                  className={`border px-4 py-2 text-sm font-bold ${
                    mcpTab === t.id
                      ? 'border-[#3d7a3a] bg-[#3d7a3a] text-[#f7f5f0]'
                      : 'border-[#161513]/30 bg-[#faf9f5] text-[#161513] hover:border-[#3d7a3a]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {mcpTab === 'claude' && (
              <div className="mt-5 space-y-3 border border-[#ddd7c8] bg-[#faf9f5] p-5 text-base text-[#161513]">
                <div>
                  <strong>1. Agrega el conector:</strong> abre el diálogo de Claude con el nombre y la URL listos
                  (funciona en plan gratuito).
                </div>
                <a
                  href={`https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent('NormaEval | Router BCN LeyChile')}&connectorUrl=${encodeURIComponent(`${API_BASE}/mcp`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block bg-[#3d7a3a] px-5 py-2.5 text-sm font-semibold text-[#f7f5f0] hover:bg-[#2f5f2d]"
                >
                  Abrir en Claude →
                </a>
                <div className="text-sm text-[#6b6862]">
                  Plan B: en Claude abre <strong>+ › Conectores › Agregar conector personalizado</strong> y pega{' '}
                  <code className="font-mono-tabular text-[#161513]">{API_BASE}/mcp</code>.
                </div>
              </div>
            )}

            {mcpTab === 'chatgpt' && (
              <div className="mt-5 space-y-3 border border-[#ddd7c8] bg-[#faf9f5] p-5 text-base text-[#161513]">
                <div>
                  <strong>1. Abre chatgpt.com:</strong> arriba a la derecha haz clic en{' '}
                  <strong>Agregar › Crear aplicación MCP</strong>.
                </div>
                <a
                  href="https://chatgpt.com/plugins"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block bg-[#161513] px-5 py-2.5 text-sm font-semibold text-[#f7f5f0] hover:bg-[#3d7a3a]"
                >
                  Abrir chatgpt.com →
                </a>
                <div className="text-sm text-[#6b6862]">
                  Nombre: <strong className="text-[#161513]">NormaEval | Router BCN LeyChile</strong> · URL:{' '}
                  <code className="font-mono-tabular text-[#161513]">{API_BASE}/mcp</code>
                </div>
              </div>
            )}

            {mcpTab === 'antigravity' && (
              <div className="mt-5 space-y-3 border border-[#ddd7c8] bg-[#faf9f5] p-5 text-base text-[#161513]">
                <div>
                  <strong>En Antigravity IDE:</strong> abre{' '}
                  <strong>… › MCP Servers › Manage MCP Servers › View raw config</strong> (
                  <code className="font-mono-tabular text-sm">~/.gemini/config/mcp_config.json</code>) y pega el JSON de
                  la derecha.
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(mcpSnippet);
                    setCopiedMcp(true);
                    setTimeout(() => setCopiedMcp(false), 2000);
                  }}
                  className="bg-[#3d7a3a] px-5 py-2.5 text-sm font-semibold text-[#f7f5f0] hover:bg-[#2f5f2d]"
                >
                  {copiedMcp ? 'Copiado' : 'Copiar configuración JSON / CLI'}
                </button>
              </div>
            )}

            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={mcpLoading}
                onClick={() => void handleTestLiveMcp('call')}
                className="bg-[#161513] px-5 py-3 text-sm font-semibold text-[#f7f5f0] hover:bg-[#3d7a3a] disabled:opacity-60"
              >
                {mcpLoading ? 'Consultando /mcp...' : 'Probar Router vía MCP en vivo'}
              </button>
              <button
                type="button"
                disabled={mcpLoading}
                onClick={() => void handleTestLiveMcp('list')}
                className="border border-[#161513] bg-[#faf9f5] px-5 py-3 text-sm font-semibold text-[#161513] hover:bg-[#161513] hover:text-[#f7f5f0]"
              >
                Ver tools/list
              </button>
            </div>
          </div>

          <div className="flex flex-col justify-between bg-[#161513] px-8 py-14 text-[#f7f5f0] sm:px-12">
            <div>
              <div className="text-base font-semibold text-[#e3ebd9]">
                {mcpResponse ? 'Respuesta JSON-RPC 2.0 en vivo desde /mcp' : 'Configuración y prompt de prueba'}
              </div>
              <pre className="font-mono-tabular mt-4 max-h-64 overflow-auto border border-[#3a3731] bg-[#1f1e1b] p-5 text-sm leading-relaxed text-[#e3ebd9]">
                {mcpResponse ?? mcpSnippet}
              </pre>
            </div>
            <div className="mt-5 border-t border-[#3a3731] pt-4 text-sm text-[#b8b3a8]">
              <strong className="text-[#f7f5f0]">Prueba este prompt en Claude / ChatGPT / Antigravity:</strong>{' '}
              “Usa el conector NormaEval para ejecutar <code className="text-[#f7f5f0]">clasificar_expediente</code>{' '}
              sobre una solicitud de traslado de derechos de agua DGA (Art. 163), dime qué tools activó y muéstrame el
              texto oficial de BCN LeyChile.”
            </div>
          </div>
        </section>

        {/* FOOTER */}
        <footer className="bg-[#161513] px-8 pt-10 pb-24 text-[#f7f5f0] sm:px-12 sm:pb-20">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6">
            <div>
              <div className="text-lg font-bold">NormaEval · Juan Enriquez Ramos</div>
              <p className="mt-1 text-base text-[#b8b3a8]">
                Bioquímica · Biología Computacional (Uniandes) · Python, TypeScript, FastAPI y MCP.
              </p>
            </div>
            <div className="flex flex-wrap gap-4 text-base font-medium">
              <a
                href="https://www.linkedin.com/in/juan-enriquez-ramos/"
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-[#f7f5f0] px-5 py-2 text-[#f7f5f0] hover:bg-[#f7f5f0] hover:text-[#161513]"
              >
                LinkedIn
              </a>
              <a
                href="https://github.com/jdecore/norma-eval"
                target="_blank"
                rel="noreferrer"
                className="rounded-full bg-[#3d7a3a] px-5 py-2 text-[#f7f5f0] hover:bg-[#2f5f2d]"
              >
                GitHub
              </a>
            </div>
          </div>
        </footer>
      </main>

      <div className="fixed right-5 bottom-5 z-50 flex rounded-full border border-[#ddd7c8] bg-[#faf9f5] p-1 shadow-md">
        <button
          type="button"
          aria-pressed={true}
          onClick={() => setViewMode('human')}
          className="rounded-full bg-[#3d7a3a] px-4 py-1.5 text-sm font-semibold text-[#f7f5f0]"
        >
          HUMAN
        </button>
        <button
          type="button"
          aria-pressed={false}
          onClick={() => setViewMode('agent')}
          className="rounded-full px-4 py-1.5 text-sm font-semibold text-[#6b6862] hover:text-[#161513]"
        >
          AGENT
        </button>
      </div>
    </div>
  );
}
