import { useMemo, useState } from "react";
import { type Metric, scoreModel } from "../core/eval/score";
import type { ModelView } from "../core/model/store";
import { parseModelYaml } from "../core/model/yaml";

// The model scored against an expected one, as `--expect` does on the command
// line, kept up to date as the model changes. Loading an example compares with
// its expected model automatically.

export interface Expected {
  name: string;
  view: ModelView;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

const METRICS = [
  ["entities", "Entities"],
  ["attributes", "Attributes"],
  ["relations", "Relations"],
] as const;

export function ScoreBar({ yaml, expected, onRemove }: { yaml: string; expected: Expected; onRemove(): void }) {
  const [open, setOpen] = useState(false);
  const score = useMemo(() => {
    try {
      return scoreModel(parseModelYaml(yaml), expected.view);
    } catch {
      return undefined;
    }
  }, [yaml, expected]);
  if (!score) return null;

  const differences = (m: Metric) => [...m.missing.map((x) => `missing ${x}`), ...m.extra.map((x) => `extra ${x}`)];

  return (
    <div className="score">
      <div className="score-line">
        <button type="button" className="score-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="score-label">vs {expected.name}</span>
          {METRICS.map(([key, label]) => (
            <span key={key} className={score[key].f1 === 1 ? "score-full" : "score-part"}>
              {label.toLowerCase()} {pct(score[key].f1)}
            </span>
          ))}
        </button>
        <button type="button" className="ghost" aria-label="Stop comparing" onClick={onRemove}>
          ×
        </button>
      </div>
      {open ? (
        <div className="score-details">
          <table>
            <thead>
              <tr>
                <th />
                <th>precision</th>
                <th>recall</th>
                <th>F1</th>
              </tr>
            </thead>
            <tbody>
              {METRICS.map(([key, label]) => (
                <tr key={key}>
                  <th>{label}</th>
                  <td>{pct(score[key].precision)}</td>
                  <td>{pct(score[key].recall)}</td>
                  <td>{pct(score[key].f1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {METRICS.flatMap(([key]) => differences(score[key])).length === 0 ? (
            <p className="hint">Everything matches.</p>
          ) : (
            <ul className="score-diff">
              {METRICS.flatMap(([key]) => differences(score[key]).map((line) => <li key={`${key}:${line}`}>{line}</li>))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
