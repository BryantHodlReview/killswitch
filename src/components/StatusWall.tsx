"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type PublicStatus = {
  version: string;
  status: string;
  checkedAt: string;
  uptimeSec: number;
  subsystems: Record<string, string>;
  telemetry: {
    publicQesScansRecorded: number;
    chainsSupported: number;
  };
};

const SUBSYSTEM_LABELS: Record<string, string> = {
  database: "Database",
  qesScanner: "QES Scanner",
  threatGraph: "Threat Graph",
  alertDispatcher: "Alert Dispatcher",
  auditChain: "Audit Chain",
  secretLeakGuard: "Secret-Leak Guard",
};

export function StatusWall() {
  const [data, setData] = useState<PublicStatus | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/public/status", { cache: "no-store" });
      const body = (await response.json()) as PublicStatus & { error?: string };
      if (!response.ok && !body.version) {
        setError(body.error || "Status check failed");
        return;
      }
      setData(body);
      setError("");
    } catch {
      setError("Status endpoint is unreachable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      void load();
    }, 15000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <div className="status-wall">
      <div className="status-wall-top">
        <div>
          <div className="kicker">Live Security & Uptime Wall</div>
          <h1>Killswitch public status</h1>
          <p className="muted">
            These figures come from the running server. Uptime is process uptime. Scan totals come from the public QES
            feed store.
          </p>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => void load()} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {error ? <p className="error">{error}</p> : null}

      {data ? (
        <>
          <section className="card status-hero">
            <div className={`pill ${data.status === "OPERATIONAL" ? "green" : "warning"}`}>{data.status}</div>
            <p>
              Version {data.version} · checked {new Date(data.checkedAt).toLocaleString()} · uptime{" "}
              {Math.floor(data.uptimeSec)}s
            </p>
          </section>

          <section className="status-grid">
            {Object.entries(data.subsystems).map(([key, value]) => (
              <article key={key} className="card">
                <div className="kicker">{SUBSYSTEM_LABELS[key] || key}</div>
                <strong>{value}</strong>
              </article>
            ))}
          </section>

          <section className="card">
            <h2>Live telemetry</h2>
            <p>Public QES scans recorded: {data.telemetry.publicQesScansRecorded}</p>
            <p>Chains supported: {data.telemetry.chainsSupported}</p>
          </section>
        </>
      ) : (
        <p className="muted">{loading ? "Loading live status…" : "No status payload yet."}</p>
      )}

      <div className="hero-actions">
        <Link href="/token" className="btn">
          Token verification
        </Link>
        <Link href="/sdk" className="btn">
          Bot SDK
        </Link>
        <Link href="/" className="btn btn-ghost">
          Public QES Scanner
        </Link>
      </div>
    </div>
  );
}
