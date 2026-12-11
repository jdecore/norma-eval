import { useMemo, useState } from 'react';
import { evaluateLocally, PRESET_CASES, type EvaluationResult } from './engine';

const API_BASE = (
  (import.meta.env.VITE_API_URL as string | undefined) || 'https://norma-eval.onrender.com'
).replace(/\/$/, '');
const CLP_PER_USD = 940;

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
  const [apiMode, setApiMode] = useState<'local' | 'fastapi'>('local');
  const [loading, setLoading] = useState(false);

  // Simulador 23 -> 75 municipios
  const [municipalities, setMunicipalities] = useState<number>(23);
  const [dossiersPerMuni, setDossiersPerMuni] = useState<number>(180);
  const [localFilterPct, setLocalFilterPct] = useState<number>(58);

  async function runEvaluation(inputQuery: string) {
    setLoading(true);
    if (API_BASE) {
      try {
        const res = await fetch(`${API_BASE}/api/evaluate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: inputQuery }),
        });
        if (res.ok) {
          const data = (await res.json()) as EvaluationResult;
          setResult(data);
          setApiMode('fastapi');
          setLoading(false);
          return;
        }
      } catch {
        // Fallback automático al motor local calibrado
      }
    }
    setResult(evaluateLocally(inputQuery));
    setApiMode('local');
    setLoading(false);
  }

  const sim = useMemo(() => {
    const queriesPerDossier = 8;
    const totalQueries = municipalities * dossiersPerMuni * queriesPerDossier;
    const llmCostPerQuery = 0.018; // USD promedio con contexto RAG completo
    const baselineUsd = totalQueries * llmCostPerQuery;
    const localResolved = Math.round(totalQueries * (localFilterPct / 100));
    const llmCallsAfter = totalQueries - localResolved;
    const optimizedUsd = llmCallsAfter * llmCostPerQuery;
    const monthlySavingsUsd = baselineUsd - optimizedUsd;
    return {
      totalQueries,
      localResolved,
      baselineClp: Math.round(baselineUsd * CLP_PER_USD),
      optimizedClp: Math.round(optimizedUsd * CLP_PER_USD),
      monthlySavingsClp: Math.round(monthlySavingsUsd * CLP_PER_USD),
      monthlySavingsUsd: Math.round(monthlySavingsUsd),
      annualSavingsUsd: Math.round(monthlySavingsUsd * 12),
    };
  }, [municipalities, dossiersPerMuni, localFilterPct]);

  const agentMarkdown = useMemo(
    () => `# NormaEval — Agent View

- **Propósito:** MVP funcional de screening con modelo de decisión local (<=500M, \`vllm-sr/vela3.1-fast\`), citas RAG verificables subrayadas en fuente y control de alucinaciones para normativa municipal (OGUC / PRC).
- **Backend real:** Python + FastAPI (\`backend/main.py\`, \`pytest\`, Dockerfile listo para Hugging Face Spaces CPU gratis).
- **Frontend:** TypeScript + React + Tailwind v4 (\`frontend/\`, Vitest, Cloudflare Workers).
- **Consulta activa:** ${query}
- **Resultado actual:** Categoría \`${result.category}\` · Confianza \`${Math.round(result.confidence * 100)}%\` · Ruta \`${result.route}\` · Veredicto \`${result.verdict}\`
- **Simulador actual (${municipalities} municipios, ${localFilterPct}% filtrado local):** Ahorro estimado de $${sim.monthlySavingsUsd.toLocaleString('es-CL')} USD/mes ($${sim.monthlySavingsClp.toLocaleString('es-CL')} CLP/mes).
- **Autor:** Juan Enriquez Ramos (Bioquímica · Maestría en Biología Computacional, Uniandes · Python, TypeScript, QA e IA).
`,
    [query, result, municipalities, localFilterPct, sim]
  );

  if (viewMode === 'agent') {
    return (
      <main className="min-h-screen bg-[#161513] px-6 py-10 text-[#f7f5f0]">
        <div className="mx-auto max-w-4xl border border-[#3a3731] bg-[#1f1e1b] p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#3a3731] pb-6">
            <div>
              <h1 className="text-2xl font-bold text-[#f7f5f0]">NormaEval — Agent View</h1>
              <p className="mt-1 text-base text-[#b8b3a8]">
                Estado estructurado en Markdown del evaluador RAG y simulador de costos.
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
            <a href="#nudo" className="hover:text-[#161513]">Evaluador</a>
            <a href="#desenlace" className="hover:text-[#161513]">Ahorro</a>
            <a href="#conclusion" className="hover:text-[#161513]">Perfil</a>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1440px] flex-col gap-3 p-3">
        {/* HERO — COLOR SÓLIDO VERDE MUSGO BIPBOP */}
        <section className="flex min-h-[420px] flex-col items-center justify-center bg-[#3d7a3a] px-6 py-20 text-center text-[#f7f5f0]">
          <h1 className="font-heavy-native mx-auto max-w-4xl break-words text-4xl text-[#f7f5f0] sm:text-6xl lg:text-7xl">
            Filtrar antes del LLM ahorra dinero y frena alucinaciones.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-xl leading-relaxed text-[#e3ebd9]">
            Un modelo de decisión local (&le;500M) clasifica cada consulta normativa, ancla citas verificables y solo
            escala al LLM caro cuando hay conflicto real.
          </p>
        </section>

        {/* ACTO 1: INICIO */}
        <section id="inicio" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="flex flex-col justify-center bg-[#f7f5f0] px-8 py-14 sm:px-12">
            <h2 className="font-heavy-native text-4xl text-[#161513] sm:text-5xl">
              Inicio: escalar de 23 a 100 municipios rompe el costo.
            </h2>
            <p className="mt-5 text-lg leading-relaxed text-[#6b6862]">
              Cuando un asistente municipal pasa de 23 a 100 comunas, mandar cada pregunta de expedientes a un LLM
              grande multiplica la factura de tokens. Peor aún: si un PRC local contradice la OGUC o el usuario pregunta
              por un artículo inexistente, el modelo tiende a inventar.
            </p>
          </div>

          <div className="flex flex-col justify-center bg-[#ede9e0] px-8 py-14 sm:px-12">
            <h3 className="text-3xl font-bold tracking-tight text-[#161513]">
              El principio de screening (de Bioquímica a IA)
            </h3>
            <p className="mt-4 text-lg leading-relaxed text-[#161513]">
              En laboratorio nunca corres el ensayo más caro sobre 100.000 muestras. Primero pasas un{' '}
              <strong>screening rápido y barato</strong> de alta sensibilidad y solo escalas los casos ambiguos.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#ddd7c8] pt-6">
              <div>
                <div className="font-mono-tabular text-3xl font-bold text-[#3d7a3a]">380M</div>
                <div className="mt-1 text-base text-[#6b6862]">
                  Modelo local <code className="font-mono-tabular text-[#161513]">vela3.1-fast</code> en CPU/ONNX ($0/llamada)
                </div>
              </div>
              <div>
                <div className="font-mono-tabular text-3xl font-bold text-[#b54836]">0</div>
                <div className="mt-1 text-base text-[#6b6862]">
                  Respuestas sin cita exacta subrayada en el texto fuente
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ACTO 2: NUDO — EVALUADOR INTERACTIVO + CITAS + ORQUESTADOR */}
        <section id="nudo" className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="flex flex-col justify-between bg-[#faf9f5] px-8 py-12 lg:col-span-5 sm:px-10">
            <div>
              <h2 className="font-heavy-native text-4xl text-[#161513]">
                Nudo: prueba el router local y las citas.
              </h2>
              <p className="mt-3 text-base leading-relaxed text-[#6b6862]">
                Elige un caso de prueba o escribe tu propia consulta normativa. El motor evalúa confianza, decide si
                ahorra la llamada al LLM y ancla la cita.
              </p>

              <div className="mt-6 flex flex-col gap-2.5">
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

              <div className="mt-6">
                <label htmlFor="norma-query" className="block text-base font-semibold text-[#161513]">
                  Consulta normativa (editable)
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
                  {loading ? 'Evaluando...' : 'Evaluar consulta ahora'}
                </button>
              </div>
            </div>

            <div className="mt-6 border-t border-[#ddd7c8] pt-4 text-sm text-[#6b6862]">
              Motor activo:{' '}
              <strong className="text-[#161513]">
                {apiMode === 'fastapi' ? 'FastAPI remoto conectado' : 'Screening local calibrado (misma lógica FastAPI)'}
              </strong>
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
                    {result.model_id} · {result.latency_ms} ms
                  </div>
                  <h3 className="mt-1 text-2xl font-bold text-[#161513]">
                    Ruta: {result.route.replaceAll('_', ' ')}
                  </h3>
                </div>
                <span
                  className={`font-mono-tabular px-4 py-1.5 text-sm font-bold ${
                    result.verdict === 'PASS'
                      ? 'bg-[#e3ebd9] text-[#2f5f2d]'
                      : result.verdict === 'BLOCKED_HALLUCINATION'
                        ? 'bg-[#f2dcd4] text-[#b54836]'
                        : 'bg-[#ede9e0] text-[#161513]'
                  }`}
                >
                  {result.verdict} · {Math.round(result.confidence * 100)}%
                </span>
              </div>

              <p className="mt-5 text-lg leading-relaxed text-[#161513]">{result.explanation}</p>

              {/* CITA VERIFICABLE SUBRAYADA */}
              <div className="mt-6 border border-[#ddd7c8] bg-[#faf9f5] p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-tabular text-sm font-bold text-[#3d7a3a]">
                    CITA VERIFICABLE EN FUENTE
                  </span>
                  {result.citation && (
                    <a
                      href={result.citation.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-semibold text-[#3d7a3a] underline hover:text-[#2f5f2d]"
                    >
                      Abrir norma en LeyChile →
                    </a>
                  )}
                </div>

                {result.citation ? (
                  <div className="mt-3">
                    <div className="text-base font-bold text-[#161513]">
                      {result.citation.source} — {result.citation.article}
                    </div>
                    <div className="mt-3">
                      <HighlightedPassage
                        fullText={result.citation.full_text}
                        highlight={result.citation.highlight}
                      />
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-base font-medium text-[#b54836]">
                    Sin respaldo normativo en el corpus. El sistema se abstiene en lugar de inventar un artículo.
                  </p>
                )}
              </div>

              {/* TRAZA DEL ORQUESTADOR */}
              <div className="mt-6">
                <div className="font-mono-tabular text-sm font-bold text-[#6b6862]">
                  TRAZA DEL ORQUESTADOR (3 PASOS SIN BUCLES)
                </div>
                <div className="mt-3 divide-y divide-[#ddd7c8] border border-[#ddd7c8] bg-[#faf9f5]">
                  {result.orchestrator_trace.map((t) => (
                    <div key={t.step} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div>
                        <div className="text-base font-semibold text-[#161513]">{t.step}</div>
                        <div className="text-sm text-[#6b6862]">{t.detail}</div>
                      </div>
                      <span className="font-mono-tabular bg-[#ede9e0] px-2.5 py-1 text-sm font-semibold text-[#161513]">
                        {t.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ACTO 3: DESENLACE — SIMULADOR DE AHORRO 23 -> 100 MUNICIPIOS */}
        <section id="desenlace" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="bg-[#faf9f5] px-8 py-14 sm:px-12">
            <h2 className="font-heavy-native text-4xl text-[#161513]">
              Desenlace: cuánto ahorra a escala (23 → 100 municipios).
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-[#6b6862]">
              Ajusta el número de municipios y el porcentaje de consultas resueltas por el clasificador local de 380M
              (costo $0) antes de tocar el LLM grande.
            </p>

            <div className="mt-8 space-y-6">
              <div>
                <div className="flex justify-between text-base font-semibold">
                  <label htmlFor="munis-range">Municipios activos</label>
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
                  <label htmlFor="dossiers-range">Expedientes / mes por municipio</label>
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
                  <label htmlFor="filter-range">% resuelto por modelo local (&le;500M)</label>
                  <span className="font-mono-tabular text-[#3d7a3a]">{localFilterPct}%</span>
                </div>
                <input
                  id="filter-range"
                  type="range"
                  min={20}
                  max={80}
                  value={localFilterPct}
                  onChange={(e) => setLocalFilterPct(Number(e.target.value))}
                  className="mt-2 w-full accent-[#3d7a3a]"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-center bg-[#161513] px-8 py-14 text-[#f7f5f0] sm:px-12">
            <div className="font-mono-tabular text-base text-[#e3ebd9]">AHORRO MENSUAL ESTIMADO</div>
            <div className="font-mono-tabular mt-2 text-5xl font-bold text-[#f7f5f0] sm:text-6xl">
              ${sim.monthlySavingsClp.toLocaleString('es-CL')} CLP
            </div>
            <div className="font-mono-tabular mt-2 text-xl text-[#e3ebd9]">
              ${sim.monthlySavingsUsd.toLocaleString('es-CL')} USD / mes · ${sim.annualSavingsUsd.toLocaleString('es-CL')} USD / año
            </div>

            <div className="mt-8 grid grid-cols-2 gap-4 border-t border-[#3a3731] pt-6">
              <div>
                <div className="text-sm text-[#b8b3a8]">Costo mensual sin filtro</div>
                <div className="font-mono-tabular mt-1 text-2xl font-bold text-[#f2dcd4]">
                  ${sim.baselineClp.toLocaleString('es-CL')} CLP
                </div>
              </div>
              <div>
                <div className="text-sm text-[#b8b3a8]">Costo mensual con filtro local</div>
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

        {/* ACTO 4: CONCLUSIÓN */}
        <section id="conclusion" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="bg-[#f7f5f0] px-8 py-14 sm:px-12">
            <h2 className="font-heavy-native text-4xl text-[#161513]">
              Conclusión: rigor científico aplicado a ingeniería con agentes.
            </h2>
            <p className="mt-5 text-lg leading-relaxed text-[#6b6862]">
              Vengo de Bioquímica y Maestría en Biología Computacional (Universidad de los Andes). Construyo software
              en Python y TypeScript apoyado en agentes de IA, pero verificando cada salida con pruebas automatizadas,
              métricas de costo y citas comprobables.
            </p>
          </div>

          <div className="flex flex-col justify-center bg-[#ede9e0] px-8 py-14 sm:px-12">
            <h3 className="text-3xl font-bold text-[#161513]">Qué incluye este repositorio</h3>
            <ul className="mt-5 space-y-3 text-base text-[#161513]">
              <li>
                <strong>Backend Python + FastAPI:</strong> endpoint <code className="font-mono-tabular">/api/evaluate</code>{' '}
                desplegado en vivo en Render, con tests <code className="font-mono-tabular">pytest</code> y{' '}
                <code className="font-mono-tabular">Dockerfile</code>.
              </li>
              <li>
                <strong>Frontend TypeScript + React:</strong> citas subrayadas, traza del orquestador, simulador CLP/USD
                y tests <code className="font-mono-tabular">Vitest</code> en Cloudflare Workers.
              </li>
              <li>
                <strong>Optimización agéntica:</strong> vista <code className="font-mono-tabular">HUMAN | AGENT</code> y{' '}
                <code className="font-mono-tabular">/llms.txt</code>.
              </li>
            </ul>

            <div className="mt-6 border-t border-[#ddd7c8] pt-5">
              <h4 className="font-mono-tabular text-sm font-bold text-[#3d7a3a]">
                REFERENCIAS VERIFICADAS (APA 7)
              </h4>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-[#6b6862]">
                <li>
                  <a
                    href="https://www.bcn.cl/leychile/navegar?idNorma=8201"
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-[#3d7a3a] hover:text-[#161513]"
                  >
                    Ministerio de Vivienda y Urbanismo. (1992). <em>Decreto 47: Fija nuevo texto de la Ordenanza General de la Ley General de Urbanismo y Construcciones (OGUC)</em>. Biblioteca del Congreso Nacional de Chile.
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.bcn.cl/leychile/navegar?idNorma=13560"
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-[#3d7a3a] hover:text-[#161513]"
                  >
                    Ministerio de Vivienda y Urbanismo. (1976). <em>Decreto con Fuerza de Ley 458: Aprueba nueva Ley General de Urbanismo y Construcciones (LGUC)</em>. Biblioteca del Congreso Nacional de Chile.
                  </a>
                </li>
                <li>
                  <a
                    href="https://huggingface.co/vllm-sr/vela3.1-fast"
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-[#3d7a3a] hover:text-[#161513]"
                  >
                    vLLM Semantic Router. (2026). <em>vllm-sr/vela3.1-fast (380M decision model)</em> [Modelo]. Hugging Face.
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* FOOTER */}
        <footer className="bg-[#161513] px-8 pt-10 pb-24 text-[#f7f5f0] sm:px-12 sm:pb-20">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6">
            <div>
              <div className="text-lg font-bold">NormaEval · Caso técnico independiente · Juan Enriquez Ramos</div>
              <p className="mt-1 text-base text-[#b8b3a8]">
                Python · TypeScript · FastAPI · QA &amp; AI Evals. Sin afiliación comercial.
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
                href="https://github.com/jdecore"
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

      {/* TOGGLE HUMAN | AGENT EN ESQUINA INFERIOR DERECHA (CLOUDFLARE) */}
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
