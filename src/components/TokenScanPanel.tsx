"use client";

import { FormEvent, useState } from "react";
import { CopyButton } from "./CopyButton";
import type { TokenScanChain, TokenScanResult } from "@/lib/token-scan";

const TOKEN_SCAN_CHAINS: TokenScanChain[] = [
  "solana",
  "ethereum",
  "base",
  "arbitrum",
  "bsc",
  "polygon",
  "optimism",
  "avalanche",
];

const CHAIN_LABELS: Record<TokenScanChain, string> = {
  solana: "Solana",
  ethereum: "Ethereum",
  base: "Base",
  arbitrum: "Arbitrum",
  bsc: "BNB Chain",
  polygon: "Polygon",
  optimism: "Optimism",
  avalanche: "Avalanche",
};

function display(value: string | number | boolean): string {
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") {
    return Number.isInteger(value) ? value.toLocaleString("en-US") : value.toLocaleString("en-US", { maximumFractionDigits: 4 });
  }
  return String(value);
}

export function TokenScanPanel() {
  const [chain, setChain] = useState<TokenScanChain>("solana");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scan, setScan] = useState<TokenScanResult | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setScan(null);
    try {
      const response = await fetch("/api/public/token-scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain, address }),
      });
      const data = (await response.json()) as TokenScanResult & { error?: string; code?: string };
      if (!response.ok) {
        if (data.code === "SECRET_LEAK_BLOCKED") {
          setAddress("");
          setError("SECRET_LEAK_BLOCKED — private keys, seed phrases, and API keys are rejected and never stored.");
          return;
        }
        setError(data.error || "Scan failed");
        return;
      }
      setScan(data);
    } catch {
      setError("Token scanner is unreachable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="token-scan">
      <form className="card" onSubmit={(event) => void onSubmit(event)}>
        <label>
          Chain
          <select value={chain} onChange={(event) => setChain(event.target.value as TokenScanChain)}>
            {TOKEN_SCAN_CHAINS.map((item) => (
              <option key={item} value={item}>
                {CHAIN_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Token mint or contract
          <input
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder={chain === "solana" ? "Solana mint address" : "0x contract address"}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </label>
        <p className="muted small">Read-only public lookup. Never paste private keys or seed phrases.</p>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? "Scanning live sources…" : "Scan token risk"}
        </button>
        {error ? <p className="error">{error}</p> : null}
      </form>

      {scan ? (
        <article className={`card token-risk-card token-risk-${scan.grade.toLowerCase()}`}>
          <div className="kicker">Killswitch Token Risk Card</div>
          <div className="row">
            <strong>
              {display(scan.market.symbol)} · {CHAIN_LABELS[scan.chain]}
            </strong>
            <span className={`pill ${scan.grade === "LOW" ? "green" : scan.grade === "MEDIUM" ? "warning" : "down"}`}>
              {scan.grade}
            </span>
          </div>
          <p className="mono small">{scan.address}</p>
          <ul className="token-findings">
            {scan.findings.map((finding) => (
              <li key={finding.text}>
                <strong>{finding.severity}</strong> {finding.text}
              </li>
            ))}
          </ul>
          <div className="status-grid">
            <article className="card">
              <div className="kicker">Price USD</div>
              <strong>{display(scan.market.priceUsd)}</strong>
            </article>
            <article className="card">
              <div className="kicker">Liquidity USD</div>
              <strong>{display(scan.market.liquidityUsd)}</strong>
            </article>
            <article className="card">
              <div className="kicker">24h volume USD</div>
              <strong>{display(scan.market.volumeUsd24h)}</strong>
            </article>
            <article className="card">
              <div className="kicker">FDV</div>
              <strong>{display(scan.market.fdv)}</strong>
            </article>
            <article className="card">
              <div className="kicker">DEX</div>
              <strong>{display(scan.market.dex)}</strong>
            </article>
            <article className="card">
              <div className="kicker">Name</div>
              <strong>{display(scan.market.name)}</strong>
            </article>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Security field</th>
                  <th>Live value</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(scan.security).map(([key, value]) => (
                  <tr key={key}>
                    <td>{key}</td>
                    <td>{display(value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="form-actions">
            <CopyButton value={scan.shareText} label="Copy X Risk Summary" />
            <a className="btn btn-primary" href={scan.shareUrl} target="_blank" rel="noopener noreferrer">
              Post on X
            </a>
          </div>
        </article>
      ) : null}
    </div>
  );
}
