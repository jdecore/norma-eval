import { useEffect, useMemo, useState } from 'react';
import { evaluateLocally, PRESET_CASES, type EvaluationResult, type NormativeCitation } from './engine';

const API_BASE = (
  (import.meta.env.VITE_API_URL as string | undefined) || 'https://norma-eval.onrender.com'
).replace(/\/$/, '');

const CLP_PER_USD = 940;
const INPUT_TOKENS_PER_QUERY = 4000;
const OUTPUT_TOKENS_PER_QUERY = 800;
const QUERIES_PER_DOSSIER = 8;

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

  const [selectedPreset, setSelectedPreset] = useState<string>(PRESET_CASES[0].id);
  const [query, setQuery] = useState<string>(PRESET_CASES[0].query);
  const [result, setResult] = useState<EvaluationResult>(() => evaluateLocally(PRESET_CASES[0].query));
  const [engineMode, setEngineMode] = useState<'fastapi' | 'local'>('local');
  const [loading, setLoading] = useState(false);

  const [liveArticles, setLiveArticles] = useState<NormativeCitation[]>([]);
  const [bcnStatus, setBcnStatus] = useState<'cargando' | 'vivo' | 'offline'>('cargando');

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

  async function runEvaluation(inputQuery: string) {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: inputQuery }),
      });
      if (res.ok) {
        const data = (await res.json()) as EvaluationResult;
        setResult(data);
        setEngineMode('fastapi');
        setLoading(false);
        return;
      }
    } catch {
      // Fallback local si Render está despertando
    }
    setResult(evaluateLocally(inputQuery));
    setEngineMode('local');
    setLoading(false);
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

  const agentMarkdown = useMemo(
    () => `# NormaEval v2 — Agent View

- **API BCN LeyChile:** ${bcnStatus === 'vivo' ? `${liveArticles.length} artículos oficiales en vivo (OGUC 8201 / Código de Aguas 5605)` : 'esperando Render'}
- **Motor activo:** ${engineMode === 'fastapi' ? 'FastAPI Python en Render + BCN Live' : 'Fallback local'}
- **Consulta activa:** ${query}
- **Router jerárquico:** ${result.domain} (${result.tools_before} -> ${result.tools_after} tools) · Ruta: ${result.route} · Veredicto: ${result.verdict} (${Math.round(result.confidence * 100)}%)
- **Estado estructurado para subagentes:** ${JSON.stringify(result.subagent_state)}
- **Compresión de contexto:** ${result.raw_tokens_est} -> ${result.compressed_tokens_est} tokens JSON
- **Simulador (${municipalities} municipios, ${selectedModel.name}, ${localFilterPct}% ahorro):** $${sim.monthlySavingsClp.toLocaleString('es-CL')} CLP/mes.
`,
    [bcnStatus, liveArticles.length, engineMode, query, result, municipalities, selectedModel, localFilterPct, sim]
  );

  if (viewMode === 'agent') {
    return (
      <main className="min-h-screen bg-[#161513] px-6 py-10 text-[#f7f5f0]">
        <div className="mx-auto max-w-4xl border border-[#3a3731] bg-[#1f1e1b] p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#3a3731] pb-6">
            <div>
              <h1 className="text-2xl font-bold text-[#f7f5f0]">NormaEval v2 — Agent View</h1>
              <p className="mt-1 text-base text-[#b8b3a8]">
                Estado estructurado real del router jerárquico (50 → 10 tools) y compresión de subagentes.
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
            <a href="#inicio" className="hover:text-[#161513]">Inicio</a>
            <a href="#nudo" className="hover:text-[#161513]">Router 50→10</a>
            <a href="#desenlace" className="hover:text-[#161513]">Ahorro CLP</a>
            <a href="#conclusion" className="hover:text-[#161513]">Fuentes</a>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1440px] flex-col gap-3 p-3">
        {/* HERO */}
        <section className="flex min-h-[380px] flex-col items-center justify-center bg-[#3d7a3a] px-6 py-20 text-center text-[#f7f5f0]">
          <h1 className="font-heavy-native mx-auto max-w-4xl break-words text-4xl text-[#f7f5f0] sm:text-6xl lg:text-7xl">
            De 50 tools planas a 10 por dominio: menos tokens y cero falsos positivos.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-xl leading-relaxed text-[#e3ebd9]">
            Router jerárquico en Python/FastAPI conectado en vivo a BCN LeyChile (OGUC + Código de Aguas DGA) con
            estado JSON estructurado para subagentes.
          </p>
        </section>

        {/* ACTO 1: INICIO — LOS 2 CUELLOS DE BOTELLA REALES DE BIPBOP / REVI */}
        <section id="inicio" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="flex flex-col justify-center bg-[#f7f5f0] px-8 py-14 sm:px-12">
            <h2 className="font-heavy-native text-4xl text-[#161513] sm:text-5xl">
              Inicio: Jev ya bajó 38% el costo, pero dos problemas siguen abiertos.
            </h2>
            <p className="mt-5 text-lg leading-relaxed text-[#6b6862]">
              Revi ya opera en <strong>23 municipalidades</strong> rumbo a <strong>100 a fines de 2027</strong>
              <Cite href="https://app.ia-revi.cl/" label="ia-revi.cl" /> y en la <strong>DGA (Celeste)</strong> para
              derechos de agua. Con Jev lograron bajar <strong>38% el costo</strong> filtrando chunks RAG, pero en su
              propio blog documentaron dos fallos reales
              <Cite href="https://bipbop.cl/blog/jevi-jev-bajo-el-38-del-costo-en-revi" label="BipBop Blog" />: elegir
              entre <strong>~50 herramientas</strong> acertó solo <strong>4/10</strong>, y podar el historial de
              subagentes <strong>subió el costo 7%</strong> y bajó la precisión (21/45 vs. 24/45).
            </p>
          </div>

          <div className="flex flex-col justify-center bg-[#ede9e0] px-8 py-14 sm:px-12">
            <h3 className="text-3xl font-bold tracking-tight text-[#161513]">
              Nuestra solución (inspirada en vLLM Semantic Router)
            </h3>
            <ul className="mt-5 space-y-3 text-base leading-relaxed text-[#161513]">
              <li>
                <strong>1. Routing jerárquico en 2 etapas (50 → 10 tools):</strong> en vez de elegir entre 50 tools
                planas, el router selecciona 1 de 4 familias (<em>DOM/OGUC</em>, <em>DGA/Celeste Aguas</em>,{' '}
                <em>Conflicto Normativo</em> o <em>Fuera de Dominio</em>) con abstención estricta.
              </li>
              <li>
                <strong>2. Estado JSON estructurado para subagentes:</strong> en vez de podar texto crudo (donde se
                pierden hallazgos), cada paso entrega un JSON tipado (<strong>~3.850 → 145 tokens</strong>) con norma
                BCN verificada.
              </li>
            </ul>
          </div>
        </section>

        {/* ACTO 2: NUDO — MVP FUNCIONAL EN VIVO */}
        <section id="nudo" className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="flex flex-col justify-between bg-[#faf9f5] px-8 py-12 lg:col-span-5 sm:px-10">
            <div>
              <h2 className="font-heavy-native text-4xl text-[#161513]">
                Nudo: prueba el router 50→10 y el estado JSON en vivo.
              </h2>
              <p className="mt-3 text-base text-[#6b6862]">
                Prueba consultas de <strong>DOM</strong>, <strong>DGA/Celeste (Código de Aguas)</strong> o temas{' '}
                <strong>fuera de dominio</strong> (como minería) para comprobar que no hay falsos positivos.
              </p>

              <div className="mt-5 flex flex-col gap-2">
                {PRESET_CASES.map((c) => {
                  const active = selectedPreset === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedPreset(c.id);
                        setQuery(c.query);
                        void runEvaluation(c.query);
                      }}
                      className={`border px-4 py-3 text-left transition ${
                        active
                          ? 'border-[#3d7a3a] bg-[#e3ebd9] text-[#161513]'
                          : 'border-[#ddd7c8] bg-[#f7f5f0] text-[#161513] hover:border-[#3d7a3a]'
                      }`}
                    >
                      <div className="font-mono-tabular text-sm font-bold text-[#3d7a3a]">{c.code}</div>
                      <div className="mt-0.5 text-base font-semibold">{c.title}</div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-5">
                <label htmlFor="norma-query" className="block text-base font-semibold text-[#161513]">
                  Escribe cualquier consulta (DOM, DGA o fuera de dominio)
                </label>
                <textarea
                  id="norma-query"
                  rows={3}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="mt-2 w-full border border-[#ddd7c8] bg-[#ffffff] p-3 text-base text-[#161513] focus:border-[#3d7a3a] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void runEvaluation(query)}
                  className="mt-3 w-full bg-[#161513] px-5 py-3 text-base font-semibold text-[#f7f5f0] hover:bg-[#3d7a3a] disabled:opacity-60"
                >
                  {loading ? 'Evaluando en FastAPI...' : 'Evaluar consulta en vivo'}
                </button>
              </div>
            </div>

            <div className="mt-6 space-y-1 border-t border-[#ddd7c8] pt-4 text-sm text-[#6b6862]">
              <div>
                API BCN LeyChile:{' '}
                <strong className="text-[#161513]">
                  {bcnStatus === 'vivo'
                    ? `${liveArticles.length} artículos reales cargados (OGUC + Código de Aguas)`
                    : bcnStatus === 'cargando'
                      ? 'Conectando a BCN vía Render...'
                      : 'Render despertando (pulsa Evaluar)'}
                </strong>
              </div>
              <div>
                Motor activo:{' '}
                <strong className="text-[#161513]">
                  {engineMode === 'fastapi'
                    ? 'FastAPI Python en Render + BCN LeyChile'
                    : 'Fallback local (misma lógica)'}
                </strong>
              </div>
            </div>
          </div>

          <div
            aria-live="polite"
            className="flex flex-col justify-between bg-[#f7f5f0] px-8 py-12 lg:col-span-7 sm:px-10"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ddd7c8] pb-5">
                <div>
                  <div className="font-mono-tabular text-sm text-[#6b6862]">
                    {result.model_id} · {result.latency_ms} ms · Tools: {result.tools_before} → {result.tools_after}
                  </div>
                  <h3 className="mt-1 text-2xl font-bold text-[#161513]">
                    Dominio: {result.domain} · {result.route.replaceAll('_', ' ')}
                  </h3>
                </div>
                <span
                  className={`font-mono-tabular px-4 py-1.5 text-sm font-bold ${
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

              <p className="mt-4 text-base leading-relaxed text-[#161513]">{result.explanation}</p>

              {/* PANEL 1: ROUTING JERÁRQUICO 50 -> 10 TOOLS */}
              <div className="mt-5 border border-[#ddd7c8] bg-[#faf9f5] p-5">
                <div className="font-mono-tabular text-sm font-bold text-[#3d7a3a]">
                  TOOLS ACTIVAS ({result.tools_after} DE {result.tools_before} · -{Math.round((1 - result.tools_after / result.tools_before) * 100)}% RUIDO)
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {result.active_tools.map((tool) => (
                    <span
                      key={tool}
                      className="font-mono-tabular border border-[#ddd7c8] bg-[#f7f5f0] px-2.5 py-1 text-xs font-medium text-[#161513]"
                    >
                      {tool}
                    </span>
                  ))}
                </div>
              </div>

              {/* PANEL 2: TEXTO OFICIAL BCN LEYCHILE */}
              <div className="mt-4 border border-[#ddd7c8] bg-[#faf9f5] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-tabular text-sm font-bold text-[#3d7a3a]">
                    TEXTO OFICIAL BCN LEYCHILE
                  </span>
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
                    Abstención obligatoria: consulta fuera del dominio DOM/DGA. Cero citas inventadas.
                  </p>
                )}
              </div>

              {/* PANEL 3: ESTADO JSON ESTRUCTURADO PARA SUBAGENTES */}
              <div className="mt-4 border border-[#ddd7c8] bg-[#161513] p-5 text-[#e3ebd9]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-tabular text-sm font-bold text-[#e3ebd9]">
                    ESTADO JSON PARA SUBAGENTES (SIN PODA DE TEXTO CRUDO)
                  </span>
                  <span className="font-mono-tabular text-xs text-[#b8b3a8]">
                    {result.raw_tokens_est} → {result.compressed_tokens_est} tokens
                  </span>
                </div>
                <pre className="font-mono-tabular mt-2 overflow-x-auto text-xs leading-relaxed text-[#f7f5f0]">
                  {JSON.stringify(result.subagent_state, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </section>

        {/* ACTO 3: DESENLACE — SIMULADOR EN PESOS CHILENOS (CLP) */}
        <section id="desenlace" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="bg-[#faf9f5] px-8 py-14 sm:px-12">
            <h2 className="font-heavy-native text-4xl text-[#161513]">
              Desenlace: impacto en pesos chilenos (23 → 100 municipios).
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#6b6862]">
              Cálculo con <strong>tarifas oficiales de API (dic 2026)</strong> sobre {QUERIES_PER_DOSSIER} consultas
              por expediente (4.000 tokens de entrada + 800 de salida, 1 USD = {CLP_PER_USD} CLP):
            </p>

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
                        ? 'border-[#3d7a3a] bg-[#e3ebd9] font-bold text-[#161513]'
                        : 'border-[#ddd7c8] bg-[#f7f5f0] text-[#161513] hover:border-[#3d7a3a]'
                    }`}
                  >
                    <div>{m.name}</div>
                    <div className="font-mono-tabular text-xs text-[#6b6862]">
                      ${m.inputPerMTok} / ${m.outputPerMTok} MTok
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {[
                { pct: 30, label: '30% AWS Bedrock' },
                { pct: 38, label: '38% Jev en Revi' },
                { pct: 85, label: '85% RouteLLM' },
              ].map((b) => (
                <button
                  key={b.pct}
                  type="button"
                  aria-pressed={localFilterPct === b.pct}
                  onClick={() => setLocalFilterPct(b.pct)}
                  className={`border px-3 py-1.5 text-sm font-semibold ${
                    localFilterPct === b.pct
                      ? 'border-[#3d7a3a] bg-[#e3ebd9] text-[#161513]'
                      : 'border-[#ddd7c8] bg-[#f7f5f0] text-[#161513] hover:border-[#3d7a3a]'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            <div className="mt-6 space-y-5">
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
                  <label htmlFor="filter-range">% de ahorro por routing + estado JSON</label>
                  <span className="font-mono-tabular text-[#3d7a3a]">{localFilterPct}%</span>
                </div>
                <input
                  id="filter-range"
                  type="range"
                  min={20}
                  max={85}
                  value={localFilterPct}
                  onChange={(e) => setLocalFilterPct(Number(e.target.value))}
                  className="mt-2 w-full accent-[#3d7a3a]"
                />
              </div>

              <div className="border-t border-[#ddd7c8] pt-3 text-sm text-[#6b6862]">
                Tarifa activa: <strong className="text-[#161513]">{selectedModel.name}</strong> ($
                {selectedModel.inputPerMTok} in / ${selectedModel.outputPerMTok} out por 1M tokens →{' '}
                <strong className="font-mono-tabular text-[#161513]">${sim.costPerQueryClp} CLP/consulta</strong>)
                <Cite href={selectedModel.url} label="Pricing oficial" />
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-center bg-[#161513] px-8 py-14 text-[#f7f5f0] sm:px-12">
            <div className="font-mono-tabular text-base text-[#e3ebd9]">AHORRO MENSUAL ESTIMADO (CLP)</div>
            <div className="font-mono-tabular mt-2 text-5xl font-bold text-[#f7f5f0] sm:text-6xl">
              ${sim.monthlySavingsClp.toLocaleString('es-CL')} CLP
            </div>
            <div className="font-mono-tabular mt-2 text-xl text-[#e3ebd9]">
              ${sim.annualSavingsClp.toLocaleString('es-CL')} CLP / año
            </div>

            <div className="mt-8 grid grid-cols-2 gap-4 border-t border-[#3a3731] pt-6">
              <div>
                <div className="text-sm text-[#b8b3a8]">Gasto mensual sin switch</div>
                <div className="font-mono-tabular mt-1 text-2xl font-bold text-[#f2dcd4]">
                  ${sim.baselineClp.toLocaleString('es-CL')} CLP
                </div>
              </div>
              <div>
                <div className="text-sm text-[#b8b3a8]">Gasto mensual con switch</div>
                <div className="font-mono-tabular mt-1 text-2xl font-bold text-[#e3ebd9]">
                  ${sim.optimizedClp.toLocaleString('es-CL')} CLP
                </div>
              </div>
            </div>

            <p className="mt-6 text-base text-[#b8b3a8]">
              Consultas totales/mes:{' '}
              <strong className="font-mono-tabular text-[#f7f5f0]">{sim.totalQueries.toLocaleString('es-CL')}</strong> ·
              Resueltas sin LLM:{' '}
              <strong className="font-mono-tabular text-[#e3ebd9]">{sim.localResolved.toLocaleString('es-CL')}</strong>.
            </p>
          </div>
        </section>

        {/* ACTO 4: CONCLUSIÓN Y FUENTES APA 7 */}
        <section id="conclusion" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="bg-[#f7f5f0] px-8 py-14 sm:px-12">
            <h2 className="font-heavy-native text-4xl text-[#161513]">
              Conclusión: rigor científico aplicado a software, aguas y normativa.
            </h2>
            <p className="mt-5 text-lg leading-relaxed text-[#6b6862]">
              Vengo de Bioquímica y Maestría en Biología Computacional (Universidad de los Andes). Entiendo tanto la
              evaluación cuantitativa de sistemas complejos (como los estudios hidrológicos de la DGA en Celeste) como la
              ingeniería práctica en Python y TypeScript para reducir tokens sin perder precisión.
            </p>
          </div>

          <div className="flex flex-col justify-center bg-[#ede9e0] px-8 py-14 sm:px-12">
            <h3 className="font-mono-tabular text-base font-bold text-[#3d7a3a]">
              FUENTES VERIFICADAS (APA 7 · CLICABLES)
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-[#161513]">
              <li>
                <a href="https://app.ia-revi.cl/" target="_blank" rel="noreferrer" className="underline decoration-[#3d7a3a]">
                  Cámara Chilena de la Construcción [CChC]. (2026). <em>Revi — Camino a 100 municipios y módulo DGA Celeste</em>.
                </a>
              </li>
              <li>
                <a href="https://bipbop.cl/blog/jevi-jev-bajo-el-38-del-costo-en-revi" target="_blank" rel="noreferrer" className="underline decoration-[#3d7a3a]">
                  Salazar, E. (2026, 23 de octubre). <em>Jevi: Jev bajó el 38% del costo en Revi</em>. BipBop.cl.
                </a>
              </li>
              <li>
                <a href="https://www.bcn.cl/leychile/navegar?idNorma=8201" target="_blank" rel="noreferrer" className="underline decoration-[#3d7a3a]">
                  MINVU. (1992). <em>Decreto 47: Ordenanza General de Urbanismo y Construcciones (OGUC)</em>. BCN LeyChile.
                </a>
              </li>
              <li>
                <a href="https://www.bcn.cl/leychile/navegar?idNorma=5605" target="_blank" rel="noreferrer" className="underline decoration-[#3d7a3a]">
                  MOP. (1981). <em>DFL 1122: Código de Aguas</em>. BCN LeyChile.
                </a>
              </li>
              <li>
                <a href="https://vllm-sr.ai/docs/intro/" target="_blank" rel="noreferrer" className="underline decoration-[#3d7a3a]">
                  vLLM Project. (2026). <em>vLLM Semantic Router — Architecture &amp; System One</em>.
                </a>
              </li>
              <li>
                <a href="https://www.lmsys.org/blog/2024-07-01-routellm/" target="_blank" rel="noreferrer" className="underline decoration-[#3d7a3a]">
                  LMSYS Org. (2024). <em>RouteLLM: Serving and Evaluating LLM Routers</em>.
                </a>
              </li>
            </ul>
          </div>
        </section>

        {/* FOOTER */}
        <footer className="bg-[#161513] px-8 pt-10 pb-24 text-[#f7f5f0] sm:px-12 sm:pb-20">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6">
            <div>
              <div className="text-lg font-bold">NormaEval v2 · MVP técnico independiente · Juan Enriquez Ramos</div>
              <p className="mt-1 text-base text-[#b8b3a8]">
                Python + FastAPI (Render) · TypeScript + React (Cloudflare) · BCN LeyChile en vivo.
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
