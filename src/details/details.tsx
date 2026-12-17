import { StrictMode, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  chunkLikelihood,
  formatPercent,
  interpret,
  MIN_RELIABLE_WORDS,
  recordKey,
  sliceCodePoints,
  THRESHOLDS,
  type DetectionRecord,
  type DetectorChunk,
  type VerdictKey,
} from "../shared/detection";

const TONE: Record<VerdictKey, string> = {
  ai: "text-error",
  "likely-ai": "text-warning",
  "not-flagged": "text-success",
};

type Load = { state: "loading" } | { state: "missing" } | { state: "ready"; record: DetectionRecord };

function Details() {
  const [load, setLoad] = useState<Load>({ state: "loading" });

  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    chrome.storage.session.get(recordKey(id)).then(
      (items) => {
        const record = items[recordKey(id)] as DetectionRecord | undefined;
        setLoad(record ? { state: "ready", record } : { state: "missing" });
      },
      () => setLoad({ state: "missing" }),
    );
  }, []);

  if (load.state === "loading") return <Shell>Loading…</Shell>;
  if (load.state === "missing") {
    return (
      <Shell>
        <div role="alert" className="alert">
          This check is no longer available. The last 10 checks are kept until the browser closes.
        </div>
      </Shell>
    );
  }
  return <Report record={load.record} />;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-8">
      <h1 className="flex items-center gap-3 text-2xl font-semibold">
        <img src="/icon256.png" alt="" className="size-10" />
        AI text check
      </h1>
      {children}
    </main>
  );
}

function Report({ record }: { record: DetectionRecord }) {
  const { output } = record;
  const i = interpret(output);
  const source = output.normalized_text ?? record.text;
  const norm = output.input.normalization;

  return (
    <Shell>
      <p className="text-base-content/70 -mt-4 text-sm">
        {record.pageUrl ? (
          <a className="link" href={record.pageUrl} target="_blank" rel="noreferrer">
            {record.pageTitle || record.pageUrl}
          </a>
        ) : (
          record.pageTitle
        )}{" "}
        · {new Date(record.checkedAt).toLocaleString()}
      </p>

      <section className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <div className={`text-6xl font-bold ${TONE[i.verdict.key]}`} data-testid="likelihood">
              {formatPercent(i.likelihood)}
            </div>
            <div className="pb-2">
              <div className="text-xl font-semibold">{i.verdict.label}</div>
              <div className="text-base-content/70 text-sm">AI likelihood (calibrated)</div>
            </div>
          </div>

          <div className="stats stats-vertical lg:stats-horizontal mt-4 border border-base-300">
            <Stat title="Raw model probability" value={formatPercent(i.rawProbability)} desc="softmax P(machine)" />
            <Stat title="Logit" value={i.logit.toFixed(3)} desc="machine − human" />
            <Stat title="Likely-AI threshold" value={THRESHOLDS.likelyAi.toFixed(1)} desc="flags 1% of human texts" />
            <Stat title="AI threshold" value={THRESHOLDS.ai.toFixed(1)} desc="flags 0.5% of human texts" />
          </div>

          {i.lowConfidence && (
            <div role="alert" className="alert alert-warning mt-4">
              {output.input.words} words. The model card says scores under {MIN_RELIABLE_WORDS} words are unreliable.
            </div>
          )}
          {norm.changed && (
            <div role="alert" className="alert alert-info mt-4">
              The text was normalized before scoring: {norm.invisible_chars_removed} invisible character
              {norm.invisible_chars_removed === 1 ? "" : "s"} removed
              {norm.lookalikes_mapped ? `, ${norm.lookalikes_mapped} lookalike letters mapped to Latin` : ""}. These are
              common tricks for evading detectors.
            </div>
          )}

          <details className="collapse-arrow collapse mt-4 border border-base-300">
            <summary className="collapse-title font-medium">How to read these numbers</summary>
            <div className="collapse-content space-y-2 text-sm">
              <p>
                The model, {output.model.repo}, outputs two logits, [human, machine]. Their difference is the{" "}
                <b>logit</b>. The model's own probability is its softmax, but at that raw cut-off (logit 0) it flags too
                much human writing, especially formal prose by non-native writers.
              </p>
              <p>
                The <b>AI likelihood</b> is the same logit shifted so that 50% falls at {THRESHOLDS.likelyAi}, the
                model card's calibrated threshold. At that logit, 1% of human texts from its benchmarks are flagged.
                Above {THRESHOLDS.ai}, 0.5% are. Treat it as a score, not a true probability.
              </p>
              <p>
                The model reads up to {output.model.max_tokens} tokens at a time. Longer text is split into equal
                chunks, each is scored, and the overall logit is the {output.chunking.aggregation}.
              </p>
              <p>A detector score is evidence, not proof. Never use it alone to accuse someone.</p>
            </div>
          </details>
        </div>
      </section>

      <section className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">Chunks ({output.chunks.length})</h2>
          <div className="overflow-x-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Tokens</th>
                  <th>Human logit</th>
                  <th>Machine logit</th>
                  <th>Logit</th>
                  <th>P(human)</th>
                  <th>P(machine)</th>
                  <th>AI likelihood</th>
                  <th>Starts with</th>
                </tr>
              </thead>
              <tbody>
                {output.chunks.map((c) => (
                  <tr key={c.index}>
                    <td>{c.index + 1}</td>
                    <td>{c.tokens}</td>
                    <td className="font-mono">{c.logits.human.toFixed(3)}</td>
                    <td className="font-mono">{c.logits.machine.toFixed(3)}</td>
                    <td className="font-mono">{c.logit.toFixed(3)}</td>
                    <td>{formatPercent(c.probabilities.human)}</td>
                    <td>{formatPercent(c.probabilities.machine)}</td>
                    <td>
                      <progress className={`progress w-20 ${progressTone(c.logit)}`} value={chunkLikelihood(c.logit) * 100} max={100} />{" "}
                      {formatPercent(chunkLikelihood(c.logit))}
                    </td>
                    <td className="text-base-content/70 max-w-64 truncate">{sliceCodePoints(source, c.char_start, c.char_start + 80)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">Text{output.normalized_text ? " (normalized)" : ""}</h2>
          {output.chunks.length > 1 && (
            <p className="text-base-content/70 text-sm">Each chunk is shaded by its AI likelihood. Hover to see its score.</p>
          )}
          <div className="max-h-[32rem] overflow-y-auto rounded border border-base-300 p-4 leading-relaxed whitespace-pre-wrap">
            <ChunkedText source={source} chunks={output.chunks} />
          </div>
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-3">
        <InfoCard
          title="Input"
          rows={[
            ["Characters", output.input.chars.toLocaleString()],
            ["Words", output.input.words.toLocaleString()],
            ["Tokens", output.input.tokens.toLocaleString()],
            ["Chunks", output.chunking.chunks],
            ["Normalized", norm.changed ? "yes" : "no"],
            ["Invisible chars removed", norm.invisible_chars_removed],
            ["Lookalikes mapped", norm.lookalikes_mapped ?? "n/a"],
          ]}
        />
        <InfoCard
          title="Model"
          rows={[
            [
              "Repo",
              <a className="link" href={`https://huggingface.co/${output.model.repo}/tree/${output.model.revision}`} target="_blank" rel="noreferrer">
                {output.model.repo}
              </a>,
            ],
            ["Revision", <code>{output.model.revision.slice(0, 12)}</code>],
            ["Labels", output.model.labels.join(", ")],
            ["Max tokens", output.model.max_tokens],
            ["Device", output.model.device ?? "?"],
            ["Precision", output.model.dtype],
            ["torch", output.model.torch ?? "?"],
            ["transformers", output.model.transformers ?? "?"],
          ]}
        />
        <InfoCard
          title="Timing"
          rows={[
            ["Model load", output.timing_ms.model_load ? ms(output.timing_ms.model_load) : "already loaded"],
            ["Tokenize", ms(output.timing_ms.tokenize)],
            ["Inference", ms(output.timing_ms.inference)],
          ]}
        />
      </div>

      <RawOutput record={record} />
    </Shell>
  );
}

function ChunkedText({ source, chunks }: { source: string; chunks: DetectorChunk[] }) {
  if (chunks.length < 2) return <>{source}</>;
  const total = Array.from(source).length;
  return (
    <>
      {sliceCodePoints(source, 0, chunks[0].char_start)}
      {chunks.map((c, n) => {
        const end = n + 1 < chunks.length ? chunks[n + 1].char_start : total;
        const p = chunkLikelihood(c.logit);
        return (
          <span
            key={c.index}
            title={`Chunk ${c.index + 1}: ${formatPercent(p)} AI likelihood (logit ${c.logit.toFixed(2)})`}
            style={{ backgroundColor: `rgba(217, 48, 37, ${(p * 0.3).toFixed(3)})` }}
            className="rounded-sm"
          >
            {sliceCodePoints(source, c.char_start, end)}
          </span>
        );
      })}
    </>
  );
}

function RawOutput({ record }: { record: DetectionRecord }) {
  const json = JSON.stringify(record.output, null, 2);
  const [copied, setCopied] = useState(false);
  return (
    <section className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title">Raw detector output</h2>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void navigator.clipboard.writeText(json).then(() => setCopied(true))}
          >
            {copied ? "Copied" : "Copy JSON"}
          </button>
        </div>
        <pre className="bg-base-200 max-h-[32rem] overflow-auto rounded p-4 text-xs" data-testid="raw-output">
          {json}
        </pre>
      </div>
    </section>
  );
}

function Stat({ title, value, desc }: { title: string; value: string; desc: string }) {
  return (
    <div className="stat">
      <div className="stat-title">{title}</div>
      <div className="stat-value text-2xl">{value}</div>
      <div className="stat-desc">{desc}</div>
    </div>
  );
}

function InfoCard({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  return (
    <section className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <h2 className="card-title">{title}</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-base-content/70">{k}</dt>
              <dd className="break-all">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

const ms = (t: number) => (t >= 1000 ? `${(t / 1000).toFixed(2)} s` : `${t.toFixed(0)} ms`);

const progressTone = (logit: number) =>
  logit >= THRESHOLDS.ai ? "progress-error" : logit >= THRESHOLDS.likelyAi ? "progress-warning" : "progress-success";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Details />
  </StrictMode>,
);
