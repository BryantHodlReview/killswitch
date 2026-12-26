"use client";

import { useEffect, useState } from "react";

type DemoBot = {
  name: string;
  label: string;
  status: string;
  heartbeat_age_s: number;
  timeout_s: number;
  kill_switch: string;
  message: string;
  rules: Array<{ rule: string; passed: boolean; severity: string; detail: string }>;
};

function age(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)}s ago`;
  if (seconds < 5400) return `${Math.round(seconds / 60)}m ago`;
  return `${(seconds / 3600).toFixed(1)}h ago`;
}

export function LandingDemo() {
  const [bots, setBots] = useState<DemoBot[]>([]);
  const [selected, setSelected] = useState<string>("vault-guard");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const res = await fetch("/api/demo/preview", { cache: "no-store" });
      const data = (await res.json()) as { bots: DemoBot[] };
      if (alive) setBots(data.bots);
    };
    load();
    const timer = setInterval(() => {
      setBots((prev) => prev.map((b) => ({ ...b, heartbeat_age_s: b.heartbeat_age_s + 5 })));
    }, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const active = bots.find((b) => b.name === selected) || bots[0];

  return (
    <div className="stack">
      <div className="bot-grid">
        {bots.map((bot, index) => (
          <button
            key={bot.name}
            type="button"
            className={`card bot-card reveal-card ${bot.status}${bot.kill_switch === "armed" || bot.status === "down" || bot.status === "warning" ? " threat" : ""}`}
            data-reveal=""
            onClick={() => setSelected(bot.name)}
            style={{ textAlign: "left", cursor: "pointer", color: "inherit", ["--reveal-delay" as string]: `${index * 70}ms` }}
          >
            <div className="row">
              <strong>{bot.label}</strong>
              <span className={`pill status-badge ${bot.status}`} data-reveal="" style={{ ["--reveal-delay" as string]: `${index * 70 + 40}ms` }}>{bot.status}</span>
            </div>
            <div className="muted small" style={{ marginTop: 8 }}>
              Last heartbeat {age(bot.heartbeat_age_s)} · timeout {bot.timeout_s}s
            </div>
            <div style={{ marginTop: 10 }}>
              <span className={`pill status-badge ${bot.kill_switch}`} data-reveal="" style={{ ["--reveal-delay" as string]: `${index * 70 + 80}ms` }}>{bot.kill_switch === "armed" ? "Kill-switch armed" : "Kill-switch disarmed"}</span>
            </div>
          </button>
        ))}
      </div>
      {active ? (
        <div className="card">
          <div className="row">
            <h3>{active.label}</h3>
            <span className={`pill ${active.status}`}>{active.status}</span>
          </div>
          <p className="muted">{active.message}</p>
          <ul className="list">
            {active.rules.length === 0 ? <li className="muted">No rule results in this sample.</li> : null}
            {active.rules.map((rule) => (
              <li key={rule.rule} className={rule.passed ? "ok" : "fail"}>
                {rule.passed ? "PASS" : "FAIL"} · {rule.rule} <span className="muted">({rule.severity})</span>
                <div className="muted">{rule.detail}</div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="card muted">Loading live sample bots…</div>
      )}
    </div>
  );
}
