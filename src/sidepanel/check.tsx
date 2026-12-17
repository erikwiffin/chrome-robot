import { useMemo, useState, type ReactNode } from "react";
import {
  chunkLikelihood,
  codePointIndexer,
  formatPercent,
  interpret,
  MIN_RELIABLE_WORDS,
  THRESHOLDS,
  type DetectionRecord,
  type Explanation,
  type VerdictKey,
} from "../shared/detection";
import { sendToBackground } from "../shared/messages";
import { findCues, GROUP_COLOR, type SignResult } from "./cues";
import { deltaColor, segments, type Mark, type Shade } from "./highlight";

const TONE: Record<VerdictKey, string> = {
  ai: "text-error",
  "likely-ai": "text-warning",
  "not-flagged": "text-success",
};

type ExplainState = { state: "idle" | "running" } | { state: "error"; message: string } | { state: "done"; explanation: Explanation };

interface Props {
  record: DetectionRecord;
  records: DetectionRecord[];
  onSelect: (id: string) => void;
}

export function CheckView({ record, records, onSelect }: Props) {
  const { output } = record;
  const i = interpret(output);
  const source = output.normalized_text ?? record.text;
  const toUtf16 = useMemo(() => codePointIndexer(source), [source]);
  const cues = useMemo(() => findCues(source), [source]);

  const [explain, setExplain] = useState<ExplainState>({ state: "idle" });
  const explanation = record.explanation ?? (explain.state === "done" ? explain.explanation : undefined);

  async function runExplain() {
    setExplain({ state: "running" });
    const result = await sendToBackground({ type: "explain-detection", id: record.id }).catch((err: unknown) => ({
      ok: false as const,
      error: String(err),
    }));
    setExplain(result.ok ? { state: "done", explanation: result.explanation } : { state: "error", message: result.error });
  }

  const flagged = output.chunks.filter((c) => c.logit >= THRESHOLDS.likelyAi).length;

  return (
    <div className="space-y-3 text-sm">
      {records.length > 1 && (
        <select className="select select-sm w-full" value={record.id} onChange={(e) => onSelect(e.target.value)} aria-label="Recent checks">
          {records.map((r) => (
            <option key={r.id} value={r.id}>
              {formatPercent(interpret(r.output).likelihood)} · {r.pageTitle || r.pageUrl || "Untitled"} · {new Date(r.checkedAt).toLocaleTimeString()}
            </option>
          ))}
        </select>
      )}

      <Card>
        <div className="flex items-end gap-3">
          <div className={`text-5xl leading-none font-bold ${TONE[i.verdict.key]}`} data-testid="likelihood">
            {formatPercent(i.likelihood)}
          </div>
          <div>
            <div className="text-base font-semibold">{i.verdict.label}</div>
            <div className="text-base-content/70 text-xs">AI likelihood (calibrated)</div>
          </div>
        </div>
        <p className="text-base-content/70 truncate text-xs">
          {record.pageUrl ? (
            <a className="link" href={record.pageUrl} target="_blank" rel="noreferrer" title={record.pageUrl}>
              {record.pageTitle || record.pageUrl}
            </a>
          ) : (
            record.pageTitle
          )}{" "}
          · {new Date(record.checkedAt).toLocaleString()}
        </p>
        <dl className="grid grid-cols-2 gap-2">
          <MiniStat label="Raw P(machine)" value={formatPercent(i.rawProbability)} />
          <MiniStat label="Logit" value={i.logit.toFixed(2)} hint={`likely AI ≥ ${THRESHOLDS.likelyAi}, AI ≥ ${THRESHOLDS.ai}`} />
          <MiniStat label="Words" value={output.input.words.toLocaleString()} />
          <MiniStat label="Chunks" value={String(output.chunking.chunks)} hint={flagged ? `${flagged} flagged` : undefined} />
        </dl>
        {i.lowConfidence && <Alert kind="warning">Under {MIN_RELIABLE_WORDS} words: the model card says the score is unreliable.</Alert>}
        {output.chunks.length > 1 && flagged > 0 && flagged < output.chunks.length && (
          <Alert kind="warning">
            {flagged} of {output.chunks.length} chunks score as likely AI on their own, so the text may be mixed. See the
            highlights below.
          </Alert>
        )}
        {output.input.normalization.changed && (
          <Alert kind="info">
            Normalized before scoring: {output.input.normalization.invisible_chars_removed} invisible characters removed
            {output.input.normalization.lookalikes_mapped ? `, ${output.input.normalization.lookalikes_mapped} lookalike letters mapped to Latin` : ""}.
            These are common tricks for evading detectors.
          </Alert>
        )}
      </Card>

      <Highlights record={record} source={source} toUtf16={toUtf16} signs={cues.signs} explanation={explanation} explain={explain} onExplain={runExplain} />

      {explanation && <Drivers explanation={explanation} source={source} toUtf16={toUtf16} />}

      <CuesCard cues={cues} />

      {output.chunks.length > 1 && (
        <Card title={`Chunks (${output.chunks.length})`}>
          <ul className="divide-base-300 divide-y">
            {output.chunks.map((c) => (
              <li key={c.index} className="py-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">#{c.index + 1}</span>
                  <progress className={`progress w-20 ${progressTone(c.logit)}`} value={chunkLikelihood(c.logit) * 100} max={100} />
                  <span>{formatPercent(chunkLikelihood(c.logit))}</span>
                  <span className="text-base-content/60 ml-auto font-mono text-xs">logit {c.logit.toFixed(2)}</span>
                </div>
                <div className="text-base-content/60 mt-1 font-mono text-xs">
                  {c.tokens} tokens · logits h {c.logits.human.toFixed(2)} / m {c.logits.machine.toFixed(2)} · P(m){" "}
                  {formatPercent(c.probabilities.machine)}
                </div>
                <div className="text-base-content/70 truncate text-xs">{source.slice(toUtf16(c.char_start), toUtf16(c.char_start + 120))}</div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Collapse title="How to read these numbers">
        <p>
          The model, {output.model.repo}, outputs two logits, [human, machine]. Their difference is the <b>logit</b>. Its
          softmax (raw P(machine)) flags too much human writing at the usual 50% cut-off, especially formal prose by
          non-native writers.
        </p>
        <p>
          The <b>AI likelihood</b> is the logit shifted so that 50% falls at {THRESHOLDS.likelyAi}, the model card's
          calibrated threshold, where 1% of human texts from its benchmarks are flagged ({THRESHOLDS.ai}: 0.5%). Treat it as
          a score, not a true probability.
        </p>
        <p>
          The model reads up to {output.model.max_tokens} tokens at a time. Longer text is split into equal chunks, and the
          overall logit is the {output.chunking.aggregation}.
        </p>
        <p>
          <b>Model highlights</b> come from re-scoring each chunk with one sentence left out. A sentence whose removal lowers
          the score pushed it towards AI (red); one whose removal raises it pushed towards human (green). Sentences can
          share the work, so removing one may change little even in AI text.
        </p>
        <p>
          <b>Writing cues</b> are GPTTrace's pattern checks. They point at typical AI phrasing but are much weaker evidence
          than the model, and the score never uses them.
        </p>
        <p>A detector score is evidence, not proof. Never use it alone to accuse someone.</p>
      </Collapse>

      <Collapse title="Input, model and timing">
        <InfoList
          rows={[
            ["Characters", output.input.chars.toLocaleString()],
            ["Tokens", output.input.tokens.toLocaleString()],
            ["Invisible chars removed", output.input.normalization.invisible_chars_removed],
            ["Lookalikes mapped", output.input.normalization.lookalikes_mapped ?? "n/a"],
            [
              "Model",
              <a className="link" href={`https://huggingface.co/${output.model.repo}/tree/${output.model.revision}`} target="_blank" rel="noreferrer">
                {output.model.repo}@{output.model.revision.slice(0, 8)}
              </a>,
            ],
            ["Labels", output.model.labels.join(", ")],
            ["Device / precision", `${output.model.device ?? "?"} / ${output.model.dtype}`],
            ["torch / transformers", `${output.model.torch ?? "?"} / ${output.model.transformers ?? "?"}`],
            ["Model load", output.timing_ms.model_load ? ms(output.timing_ms.model_load) : "already loaded"],
            ["Tokenize / inference", `${ms(output.timing_ms.tokenize)} / ${ms(output.timing_ms.inference)}`],
            ...(explanation ? ([["Explanation", `${explanation.model_passes} passes, ${ms(explanation.timing_ms.inference)}`]] as [string, ReactNode][]) : []),
          ]}
        />
      </Collapse>

      <RawOutput value={{ output, ...(explanation ? { explanation } : {}) }} />
    </div>
  );
}

function Highlights(props: {
  record: DetectionRecord;
  source: string;
  toUtf16: (cp: number) => number;
  signs: SignResult[];
  explanation: Explanation | undefined;
  explain: ExplainState;
  onExplain: () => void;
}) {
  const { record, source, toUtf16, signs, explanation, explain, onExplain } = props;
  const [showModel, setShowModel] = useState(true);
  const [showCues, setShowCues] = useState(true);
  const chunks = record.output.chunks;

  const shades: Shade[] = useMemo(() => {
    if (!showModel) return [];
    if (explanation) {
      return explanation.sentences
        .filter((s) => s.delta !== null)
        .map((s) => ({
          start: toUtf16(s.char_start),
          end: toUtf16(s.char_end),
          color: deltaColor(s.delta!),
          title: `${s.delta! >= 0 ? "+" : ""}${s.delta!.toFixed(2)} logit: ${s.delta! >= 0 ? "pushes towards AI" : "pushes towards human"}`,
          id: `sentence-${s.index}`,
        }));
    }
    if (chunks.length < 2) return [];
    return chunks.map((c, n) => ({
      start: toUtf16(c.char_start),
      end: n + 1 < chunks.length ? toUtf16(chunks[n + 1].char_start) : source.length,
      color: `rgba(220, 38, 38, ${(chunkLikelihood(c.logit) * 0.35).toFixed(3)})`,
      title: `Chunk ${c.index + 1}: ${formatPercent(chunkLikelihood(c.logit))} AI likelihood (logit ${c.logit.toFixed(2)})`,
    }));
  }, [showModel, explanation, chunks, toUtf16, source.length]);

  const marks: Mark[] = useMemo(
    () =>
      showCues
        ? signs.flatMap((s) => s.matches.map((m) => ({ start: m.index, end: m.index + m.length, color: GROUP_COLOR[s.group], label: s.label })))
        : [],
    [showCues, signs],
  );

  const parts = useMemo(() => segments(source.length, shades, marks), [source.length, shades, marks]);
  const cueCount = signs.reduce((n, s) => n + s.count, 0);

  return (
    <Card title="Highlights">
      {!explanation && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm btn-primary" onClick={onExplain} disabled={explain.state === "running"}>
            {explain.state === "running" && <span className="loading loading-spinner loading-xs" />}
            {explain.state === "running" ? "Explaining…" : "Explain with the model"}
          </button>
          <span className="text-base-content/60 text-xs">Scores each sentence's effect. One model pass per sentence.</span>
          {explain.state === "error" && (
            <span role="alert" className="text-error text-xs">
              {explain.message}
            </span>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <label className="flex cursor-pointer items-center gap-1">
          <input type="checkbox" className="checkbox checkbox-xs" checked={showModel} onChange={(e) => setShowModel(e.target.checked)} />
          {explanation ? "Model: sentences" : chunks.length > 1 ? "Model: chunks" : "Model"}
        </label>
        <label className="flex cursor-pointer items-center gap-1">
          <input type="checkbox" className="checkbox checkbox-xs" checked={showCues} onChange={(e) => setShowCues(e.target.checked)} />
          Writing cues ({cueCount})
        </label>
      </div>
      {showModel && explanation && (
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded px-1" style={{ background: deltaColor(3) }}>
            towards AI
          </span>
          <span className="rounded px-1" style={{ background: deltaColor(-3) }}>
            towards human
          </span>
          <span className="text-base-content/60">stronger colour = bigger effect</span>
        </div>
      )}
      <div className="bg-base-100 max-h-[28rem] overflow-y-auto rounded border border-base-300 p-3 leading-relaxed whitespace-pre-wrap" data-testid="highlighted-text">
        {parts.map((p) => (
          <span
            key={p.start}
            id={p.anchor}
            title={[p.shade?.title, ...p.marks.map((m) => m.label)].filter(Boolean).join(" · ") || undefined}
            style={{
              backgroundColor: p.shade?.color,
              borderBottom: p.marks.length ? `2px solid ${p.marks[0].color}` : undefined,
            }}
            className={p.marks.length ? "cue" : undefined}
          >
            {source.slice(p.start, p.end)}
          </span>
        ))}
      </div>
    </Card>
  );
}

function Drivers({ explanation, source, toUtf16 }: { explanation: Explanation; source: string; toUtf16: (cp: number) => number }) {
  const scored = explanation.sentences.filter((s) => s.delta !== null);
  const towardsAi = [...scored].filter((s) => s.delta! > 0.05).sort((a, b) => b.delta! - a.delta!).slice(0, 5);
  const towardsHuman = [...scored].filter((s) => s.delta! < -0.05).sort((a, b) => a.delta! - b.delta!).slice(0, 3);
  const jump = (index: number) => document.getElementById(`sentence-${index}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  const item = (s: (typeof scored)[number]) => (
    <li key={s.index}>
      <button type="button" className="hover:bg-base-200 flex w-full gap-2 rounded p-1 text-left" onClick={() => jump(s.index)}>
        <span className="w-12 shrink-0 font-mono text-xs" style={{ color: s.delta! > 0 ? "#b91c1c" : "#15803d" }}>
          {s.delta! > 0 ? "+" : ""}
          {s.delta!.toFixed(2)}
        </span>
        <span className="line-clamp-2 text-xs">{source.slice(toUtf16(s.char_start), toUtf16(s.char_end))}</span>
      </button>
    </li>
  );
  return (
    <Card title="What drives the score">
      {towardsAi.length > 0 && (
        <>
          <h3 className="text-xs font-semibold">Pushes towards AI</h3>
          <ul>{towardsAi.map(item)}</ul>
        </>
      )}
      {towardsHuman.length > 0 && (
        <>
          <h3 className="text-xs font-semibold">Pushes towards human</h3>
          <ul>{towardsHuman.map(item)}</ul>
        </>
      )}
      {!towardsAi.length && !towardsHuman.length && <p className="text-xs">No single sentence moves the score much on its own.</p>}
      <p className="text-base-content/60 text-xs">
        Change in the chunk's logit when the sentence is left out.
        {explanation.truncated ? " Only the first sentences were explained." : ""}
      </p>
    </Card>
  );
}

function CuesCard({ cues }: { cues: ReturnType<typeof findCues> }) {
  const { signs, stats, statNotes } = cues;
  return (
    <Card title={`Writing cues (${signs.length})`}>
      <p className="text-base-content/60 text-xs">
        GPTTrace's pattern checks, many from Wikipedia's{" "}
        <a className="link" href="https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing" target="_blank" rel="noreferrer">
          Signs of AI writing
        </a>
        . Hints, not proof: the score doesn't use them.
      </p>
      {signs.length === 0 && <p className="text-xs">No AI-typical patterns found.</p>}
      <ul className="space-y-1">
        {signs.map((s) => (
          <li key={s.id}>
            <details className="group">
              <summary className="hover:bg-base-200 flex cursor-pointer items-center gap-2 rounded p-1">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: GROUP_COLOR[s.group] }} />
                <span className="font-medium">{s.label}</span>
                <span className={`badge badge-xs ml-auto ${s.sev === "high" ? "badge-error" : s.sev === "med" ? "badge-warning" : "badge-ghost"}`}>
                  {s.count}×
                </span>
              </summary>
              <div className="space-y-1 py-1 pl-5 text-xs">
                <p>{s.desc}</p>
                <p className="text-base-content/70">
                  {[...new Set(s.matches.map((m) => m.value.trim().slice(0, 60)))].slice(0, 6).map((v) => (
                    <q key={v} className="mr-2">
                      {v}
                    </q>
                  ))}
                </p>
                <a className="link text-base-content/60" href={s.wiki} target="_blank" rel="noreferrer">
                  More on Wikipedia
                </a>
              </div>
            </details>
          </li>
        ))}
      </ul>
      <h3 className="pt-1 text-xs font-semibold">Statistics</h3>
      <InfoList
        rows={[
          ["Sentences", stats.sentCount],
          ["Avg sentence length", `${stats.avgLen} words`],
          ["Burstiness (σ/μ)", stats.burstiness],
          ["Vocabulary richness", stats.ttr],
        ]}
      />
      {statNotes.length > 0 && (
        <ul className="text-base-content/70 list-disc space-y-1 pl-4 text-xs">
          {statNotes.map((n) => (
            <li key={n.id}>
              <span className={n.x > 0.5 ? "text-warning font-medium" : undefined}>{n.label}:</span> {n.detail}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RawOutput({ value }: { value: object }) {
  const json = JSON.stringify(value, null, 2);
  const [copied, setCopied] = useState(false);
  return (
    <Collapse title="Raw detector output">
      <button type="button" className="btn btn-xs" onClick={() => void navigator.clipboard.writeText(json).then(() => setCopied(true))}>
        {copied ? "Copied" : "Copy JSON"}
      </button>
      <pre className="bg-base-200 max-h-96 overflow-auto rounded p-2 text-[11px]" data-testid="raw-output">
        {json}
      </pre>
    </Collapse>
  );
}

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="card bg-base-100 shadow-sm">
      <div className="card-body gap-2 p-3">
        {title && <h2 className="font-semibold">{title}</h2>}
        {children}
      </div>
    </section>
  );
}

function Collapse({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="collapse-arrow bg-base-100 collapse shadow-sm">
      <summary className="collapse-title min-h-0 py-2 text-sm font-medium">{title}</summary>
      <div className="collapse-content space-y-2 text-xs">{children}</div>
    </details>
  );
}

function MiniStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-base-200 rounded p-2">
      <dt className="text-base-content/60 text-xs">{label}</dt>
      <dd className="font-mono text-base font-semibold">{value}</dd>
      {hint && <dd className="text-base-content/60 text-[11px]">{hint}</dd>}
    </div>
  );
}

function Alert({ kind, children }: { kind: "warning" | "info"; children: ReactNode }) {
  return (
    <div role="alert" className={`alert alert-soft py-2 text-xs ${kind === "warning" ? "alert-warning" : "alert-info"}`}>
      <span>{children}</span>
    </div>
  );
}

function InfoList({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-base-content/60">{k}</dt>
          <dd className="break-all">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const ms = (t: number) => (t >= 1000 ? `${(t / 1000).toFixed(2)} s` : `${t.toFixed(0)} ms`);

const progressTone = (logit: number) =>
  logit >= THRESHOLDS.ai ? "progress-error" : logit >= THRESHOLDS.likelyAi ? "progress-warning" : "progress-success";
