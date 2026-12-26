"use client";

import { FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import { CopyButton } from "./CopyButton";
import {
  detectPublicChain,
  EVM_QUICK_CHAINS,
  shareOnXUrl,
} from "@/lib/public-qes-shared";
import type { PublicQesScan } from "@/lib/public-qes";
import { chainLabel, isEvmAddress, WATCHED_CHAINS, type Chain } from "@/lib/wallet";

export function PublicQesScanner() {
  const [chain, setChain] = useState<Chain | "auto">("auto");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scan, setScan] = useState<PublicQesScan | null>(null);

  const detected = useMemo(() => detectPublicChain(address), [address]);
  const showEvmSwitcher = isEvmAddress(address.trim());

  function onAddressChange(value: string) {
    setAddress(value);
    const next = detectPublicChain(value);
    if (next) setChain(next);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setScan(null);
    try {
      const res = await fetch("/api/public/qes-scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: chain === "auto" ? detected || "auto" : chain, address }),
      });
      const data = (await res.json()) as PublicQesScan & { error?: string; code?: string };
      if (!res.ok) {
        if (data.code === "SECRET_LEAK_BLOCKED") {
          setAddress("");
          setError("SECRET_LEAK_BLOCKED — private keys, seed phrases, and API keys are rejected and never stored.");
          return;
        }
        setError(data.error || "Scan failed");
        return;
      }
      setScan(data);
      setChain(data.chain);
      window.dispatchEvent(new Event("killswitch:qes-scan"));
    } catch {
      setError("Scan failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section public-qes" aria-label="Instant Quantum Exposure Scanner">
      <div className="kicker">Instant Quantum Exposure Scanner</div>
      <h2>Scan a public wallet in 3 seconds</h2>
      <p className="muted">
        No account. No wallet connect. Killswitch runs a live read-only QES check on all 10 chains.
      </p>
      <form className="card public-qes-form" onSubmit={onSubmit}>
        <label htmlFor="public-qes-chain">Chain</label>
        <select
          id="public-qes-chain"
          value={chain}
          onChange={(event) => setChain(event.target.value as Chain | "auto")}
        >
          <option value="auto">Auto-detect</option>
          {WATCHED_CHAINS.map((item) => (
            <option key={item} value={item}>
              {chainLabel(item)}
            </option>
          ))}
        </select>
        {showEvmSwitcher ? (
          <div className="public-qes-switch" role="group" aria-label="EVM chain switcher">
            {EVM_QUICK_CHAINS.map((item) => (
              <button
                key={item}
                type="button"
                className={`btn${chain === item ? " btn-primary" : ""}`}
                onClick={() => setChain(item)}
              >
                {chainLabel(item)}
              </button>
            ))}
          </div>
        ) : null}
        <label htmlFor="public-qes-address">Public wallet address</label>
        <input
          id="public-qes-address"
          value={address}
          onChange={(event) => onAddressChange(event.target.value)}
          placeholder="0x…, bc1…, or Solana address"
          autoComplete="off"
          spellCheck={false}
          required
        />
        <p className="muted small">Read-only public address lookup • Never paste private keys or seed phrases</p>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? "Scanning live chain…" : "Run QES Scan"}
        </button>
        {error ? <p className="error">{error}</p> : null}
      </form>

      {scan ? (
        <article className={`card qes-threat-card qes-threat-${scan.exposureTier.toLowerCase()}`}>
          <div className="kicker">Killswitch QES Threat Card</div>
          <div className="row">
            <strong>{scan.chainLabel}</strong>
            <span className={`qes-grade qes-${scan.exposureTier.toLowerCase()}`}>{scan.exposureTier}</span>
          </div>
          <p className="mono small">{scan.truncatedAddress}</p>
          <p className="small">{scan.pubkeyExposed ? "Public key EXPOSED" : "Public key HASH-SHIELDED"}</p>
          <p className="small">{scan.exposureEvidence}</p>
          <p>{scan.summary}</p>
          <p className="muted small">{scan.recommendation}</p>
          <div className="form-actions">
            <a className="btn btn-primary" href={shareOnXUrl(scan.chain, scan.exposureTier)} target="_blank" rel="noopener noreferrer">
              Share on X
            </a>
            <CopyButton value={scan.reportText} label="Copy Report" />
            <Link href="/signup" className="btn">
              Start 30-Day Free Trial
            </Link>
          </div>
        </article>
      ) : null}
    </section>
  );
}
