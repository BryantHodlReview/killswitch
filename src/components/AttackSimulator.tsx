"use client";

import { useState } from "react";

type Scenario = "drain" | "secret" | "threat-graph";

const SCENARIOS: Array<{ id: Scenario; title: string; detail: string }> = [
  {
    id: "drain",
    title: "40% Wallet Drain Velocity Spike",
    detail: "Runs the real Drain Velocity Radar against a synthetic 10 → 6 balance drop.",
  },
  {
    id: "secret",
    title: "Secret / Seed-Phrase Leak Attempt",
    detail: "Runs the real Secret/Key-Leak Guard against a labeled synthetic test pattern.",
  },
  {
    id: "threat-graph",
    title: "Rogue Counterparty Threat-Graph Blast Radius",
    detail: "Runs the real Threat-Graph correlation against 3 sandbox bots sharing a flagged counterparty.",
  },
];

export function AttackSimulator() {
  const [busy, setBusy] = useState<Scenario | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [status, setStatus] = useState<number | null>(null);

  async function run(scenario: Scenario) {
    setBusy(scenario);
    setError("");
    setResult(null);
    setStatus(null);
    try {
      const response = await fetch("/api/public/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenario }),
      });
      const data = (await response.json()) as Record<string, unknown>;
      setStatus(response.status);
      setResult(data);
      if (!response.ok && data.code !== "SECRET_LEAK_BLOCKED") {
        setError(String(data.error || "Simulation failed"));
      }
    } catch {
      setError("Simulator is unreachable");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="attack-simulator">
      <div className="simulate-grid">
        {SCENARIOS.map((scenario) => (
          <article key={scenario.id} className="card">
            <h2>{scenario.title}</h2>
            <p className="muted">{scenario.detail}</p>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy != null}
              onClick={() => void run(scenario.id)}
            >
              {busy === scenario.id ? "Running real engine…" : "Run scenario"}
            </button>
          </article>
        ))}
      </div>
      {error ? <p className="error">{error}</p> : null}
      {result ? (
        <section className="card simulate-result">
          <div className="kicker">Sandbox result {status != null ? `· HTTP ${status}` : ""}</div>
          {result.code === "SECRET_LEAK_BLOCKED" ? (
            <p>
              <strong>400 SECRET_LEAK_BLOCKED</strong> — {String(result.defense || "Secret blocked before storage.")}
            </p>
          ) : null}
          {result.scenario === "drain" ? (
            <p>
              Drain Velocity Radar measured a {String(result.dropPct)}% drop. The sandbox bot moved from ONLINE to PAUSED,
              and the HMAC-SHA256 kill-switch signature verified.
            </p>
          ) : null}
          {result.scenario === "threat-graph" ? (
            <p>
              Threat-Graph correlation marked the sandbox graph CRITICAL and tripped linked kill switches on 3 bots at
              once.
            </p>
          ) : null}
          <pre>{JSON.stringify(result, null, 2)}</pre>
        </section>
      ) : null}
    </div>
  );
}
