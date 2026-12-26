"use client";

import { useCallback, useEffect, useState } from "react";
import { chainLabel } from "@/lib/wallet";

type FeedItem = {
  id: string;
  chain: string;
  addressMasked: string;
  riskLevel: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  pubkeyExposed: boolean;
  summary: string;
  scannedAt: string;
};

type FeedResponse = {
  totalRecorded: number;
  items: FeedItem[];
};

export function LivePublicQesFeed() {
  const [feed, setFeed] = useState<FeedResponse | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/public/qes-feed?limit=20", { cache: "no-store" });
      const data = (await res.json()) as FeedResponse & { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not load the live threat feed");
        return;
      }
      setFeed(data);
      setError("");
    } catch {
      setError("Could not load the live threat feed");
    }
  }, []);

  useEffect(() => {
    void load();
    const onScan = () => {
      void load();
    };
    window.addEventListener("killswitch:qes-scan", onScan);
    return () => window.removeEventListener("killswitch:qes-scan", onScan);
  }, [load]);

  return (
    <section className="section card public-qes-feed" aria-label="Live Public QES Threat Feed">
      <div className="row">
        <div>
          <div className="kicker">Live Public QES Threat Feed</div>
          <h2>Recent read-only scans</h2>
        </div>
        <button className="btn" type="button" onClick={() => void load()}>
          Refresh feed
        </button>
      </div>
      <p className="muted small">
        Privacy-preserving summaries only. Addresses are masked, and leaked keys or seed phrases never enter this feed.
        {feed ? ` ${feed.totalRecorded} live scan${feed.totalRecorded === 1 ? "" : "s"} recorded.` : ""}
      </p>
      {error ? <p className="error">{error}</p> : null}
      {!feed || feed.items.length === 0 ? (
        <p className="muted">Awaiting live scan — run the Public QES Scanner above to see your real-time result appear here</p>
      ) : (
        <ol className="public-qes-feed-list">
          {feed.items.map((item) => (
            <li key={item.id} className={`public-qes-feed-item feed-${item.riskLevel.toLowerCase()}`}>
              <div className="row">
                <strong>{chainLabel(item.chain)}</strong>
                <span className={`qes-grade qes-${item.riskLevel === "CRITICAL" || item.riskLevel === "HIGH" ? "high" : item.riskLevel === "MEDIUM" ? "elevated" : "low"}`}>
                  {item.riskLevel}
                </span>
              </div>
              <p className="mono small">{item.addressMasked}</p>
              <p className="small">{item.pubkeyExposed ? "Public key EXPOSED" : "Public key HASH-SHIELDED"}</p>
              <p className="small">{item.summary}</p>
              <p className="muted small">{item.scannedAt}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
