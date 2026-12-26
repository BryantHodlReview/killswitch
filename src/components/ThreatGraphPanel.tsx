"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { chainLabel, WATCHED_CHAINS } from "@/lib/wallet";

type BlastRadius = "CLEAN" | "ELEVATED" | "CRITICAL";

type GraphNode = {
  id: string;
  kind: "wallet" | "counterparty";
  chain: string;
  address: string;
  label: string;
  flagged: boolean;
  shared: boolean;
  drainLinked: boolean;
  drained: boolean;
};

type GraphEdge = {
  walletId: string;
  counterparty: string;
  chain: string;
  direction: string;
  txCount: number;
};

type ThreatGraph = {
  status: BlastRadius;
  nodes: GraphNode[];
  edges: GraphEdge[];
  clusters: Array<{ id: string; tier: BlastRadius; reason: string; counterparty: string; chain: string; walletIds: string[] }>;
  counts: {
    watchedNodes: number;
    counterparties: number;
    sharedCounterparties: number;
    flaggedCounterparties: number;
  };
};

function nodeColor(node: GraphNode): string {
  if (node.kind === "wallet") return node.drained ? "#e11d48" : "#34d399";
  if (node.flagged || node.drainLinked) return "#e11d48";
  if (node.shared) return "#f59e0b";
  return "#94a3b8";
}

export function ThreatGraphPanel({
  onError,
  onNotice,
  onChange,
}: {
  onError: (value: string) => void;
  onNotice: (value: string) => void;
  onChange: () => Promise<void> | void;
}) {
  const [graph, setGraph] = useState<ThreatGraph | null>(null);
  const [busy, setBusy] = useState("");
  const [chain, setChain] = useState("ethereum");
  const [address, setAddress] = useState("");
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/threat-graph", { cache: "no-store" });
    if (!res.ok) return;
    setGraph((await res.json()) as ThreatGraph);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const layout = useMemo(() => {
    const wallets = graph?.nodes.filter((node) => node.kind === "wallet") ?? [];
    const counterparties = (graph?.nodes.filter((node) => node.kind === "counterparty") ?? [])
      .slice()
      .sort((a, b) => Number(b.flagged || b.drainLinked) - Number(a.flagged || a.drainLinked) || Number(b.shared) - Number(a.shared))
      .slice(0, 8);
    const height = Math.max(240, 48 + Math.max(wallets.length, counterparties.length, 1) * 44);
    const width = 680;
    const positions = new Map<string, { x: number; y: number }>();
    wallets.forEach((node, index) => {
      positions.set(node.id, { x: 108, y: 36 + index * 44 });
    });
    counterparties.forEach((node, index) => {
      positions.set(node.id, { x: 560, y: 36 + index * 44 });
    });
    return { wallets, counterparties, height, width, positions };
  }, [graph]);

  async function runScan() {
    setBusy("scan");
    onError("");
    const res = await fetch("/api/threat-graph/scan", { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as ThreatGraph & { error?: string; code?: string };
    setBusy("");
    if (!res.ok) {
      onError(body.error || "Threat-graph scan failed");
      return;
    }
    setGraph(body);
    onNotice(`Threat-graph scan complete · blast radius ${body.status}`);
    await onChange();
  }

  async function flagCounterparty(event: FormEvent) {
    event.preventDefault();
    setBusy("flag");
    onError("");
    const res = await fetch("/api/threat-graph/flag-counterparty", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chain, address, reason }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      graph?: ThreatGraph;
      affectedWallets?: unknown[];
    };
    setBusy("");
    if (!res.ok) {
      if (body.code === "SECRET_LEAK_BLOCKED") {
        setAddress("");
        setReason("");
        onError("SECRET_LEAK_BLOCKED — private keys, seed phrases, and API keys are rejected and never stored.");
        return;
      }
      onError(body.error || "Could not flag counterparty");
      return;
    }
    if (body.graph) setGraph(body.graph);
    setAddress("");
    setReason("");
    onNotice(`Flagged counterparty · ${body.affectedWallets?.length ?? 0} watched wallet(s) linked`);
    await onChange();
  }

  async function tripLinked() {
    setBusy("trip");
    onError("");
    const res = await fetch("/api/threat-graph/trip-linked", { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as { error?: string; pausedBots?: Array<{ name: string }>; graph?: ThreatGraph };
    setBusy("");
    if (!res.ok) {
      onError(body.error || "Could not trip linked kill switches");
      return;
    }
    if (body.graph) setGraph(body.graph);
    onNotice(`Paused ${body.pausedBots?.length ?? 0} linked bot(s) and armed their kill switches`);
    await onChange();
  }

  const status = graph?.status ?? "CLEAN";
  const canTrip = status === "CRITICAL" || status === "ELEVATED";

  return (
    <section className={`section card threat-graph threat-graph-${status.toLowerCase()}`} aria-label="Cross-Wallet Threat Graph">
      <div className="kicker">Cross-Wallet Threat Graph · Live in v1.8</div>
      <h2>Blast-radius correlation</h2>
      <p className="muted small">
        Killswitch maps real on-chain counterparties for your watched wallets. Shared spenders raise ELEVATED contagion
        risk. Flagged drainers or counterparties linked to a 35% drain-velocity event raise CRITICAL.
      </p>
      <div className="threat-graph-stats">
        <div>
          <b>{graph?.counts.watchedNodes ?? 0}</b>
          <span>Watched nodes</span>
        </div>
        <div>
          <b>{graph?.counts.sharedCounterparties ?? 0}</b>
          <span>Shared counterparties</span>
        </div>
        <div>
          <b className={`threat-graph-tier threat-graph-tier-${status.toLowerCase()}`}>{status}</b>
          <span>Blast radius</span>
        </div>
      </div>
      <div className="threat-graph-canvas">
        {layout.wallets.length === 0 ? (
          <p className="muted small">Add a watched wallet, then run a graph scan to map live counterparties.</p>
        ) : (
          <svg viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label="Threat graph of watched wallets and counterparties">
            {(graph?.edges ?? []).map((edge) => {
              const from = layout.positions.get(`wallet:${edge.walletId}`);
              const to = layout.positions.get(`cp:${edge.chain}:${edge.counterparty}`);
              if (!from || !to) return null;
              const target = graph?.nodes.find((node) => node.id === `cp:${edge.chain}:${edge.counterparty}`);
              return (
                <line
                  key={`${edge.walletId}:${edge.chain}:${edge.counterparty}`}
                  x1={from.x + 18}
                  y1={from.y}
                  x2={to.x - 18}
                  y2={to.y}
                  stroke={target?.flagged || target?.drainLinked ? "#e11d48" : target?.shared ? "#f59e0b" : "#475569"}
                  strokeWidth={target?.shared || target?.flagged ? 2 : 1}
                />
              );
            })}
            {[...layout.wallets, ...layout.counterparties].map((node) => {
              const point = layout.positions.get(node.id);
              if (!point) return null;
              return (
                <g key={node.id}>
                  <circle cx={point.x} cy={point.y} r={node.kind === "wallet" ? 14 : 10} fill="#040507" stroke={nodeColor(node)} strokeWidth="2" />
                  <text x={node.kind === "wallet" ? point.x + 22 : point.x - 22} y={point.y + 5} textAnchor={node.kind === "wallet" ? "start" : "end"} fill="#e8edf4" fontSize="14">
                    {node.label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      {layout.counterparties.length ? (
        <ul className="threat-graph-legend">
          {layout.counterparties.map((node) => (
            <li key={`legend:${node.id}`}>
              <span className={node.flagged || node.drainLinked ? "fail" : node.shared ? "warn" : "muted"}>
                {node.flagged ? "FLAGGED" : node.drainLinked ? "DRAIN-LINKED" : node.shared ? "SHARED" : "SEEN"}
              </span>{" "}
              {chainLabel(node.chain)} {node.address.slice(0, 8)}…{node.address.slice(-4)}
            </li>
          ))}
        </ul>
      ) : null}
      {graph?.clusters.length ? (
        <ul className="threat-graph-clusters">
          {graph.clusters.map((cluster) => (
            <li key={cluster.id}>
              <strong>{cluster.tier}</strong> · {chainLabel(cluster.chain)} {cluster.counterparty.slice(0, 10)}… · {cluster.reason}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">No shared external spenders or flagged counterparties detected.</p>
      )}
      <div className="form-actions">
        <button className="btn btn-primary" type="button" onClick={() => void runScan()} disabled={busy !== ""}>
          {busy === "scan" ? "Scanning…" : "Run Graph Scan"}
        </button>
        {canTrip ? (
          <button className="btn" type="button" onClick={() => void tripLinked()} disabled={busy !== ""}>
            {busy === "trip" ? "Tripping…" : "Trip Linked Kill Switches"}
          </button>
        ) : null}
      </div>
      <form className="threat-graph-flag" onSubmit={(event) => void flagCounterparty(event)}>
        <label htmlFor="threat-graph-chain">Flag counterparty chain</label>
        <select id="threat-graph-chain" value={chain} onChange={(event) => setChain(event.target.value)}>
          {WATCHED_CHAINS.map((item) => (
            <option key={item} value={item}>
              {chainLabel(item)}
            </option>
          ))}
        </select>
        <label htmlFor="threat-graph-address">Counterparty or spender address</label>
        <input
          id="threat-graph-address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="Public counterparty address"
          autoComplete="off"
          spellCheck={false}
          required
        />
        <label htmlFor="threat-graph-reason">Reason</label>
        <input
          id="threat-graph-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Suspected drainer or rogue spender"
          autoComplete="off"
        />
        <p className="muted small">Read-only public address lookup • Never paste private keys or seed phrases</p>
        <button className="btn" type="submit" disabled={busy !== ""}>
          {busy === "flag" ? "Flagging…" : "Flag Counterparty"}
        </button>
      </form>
    </section>
  );
}
