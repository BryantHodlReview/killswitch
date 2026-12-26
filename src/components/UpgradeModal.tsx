"use client";

import { FormEvent, useEffect, useState } from "react";
import { CopyButton } from "./CopyButton";
import { PricingCards } from "./PricingCards";
import {
  MAX_SOL_MIN,
  MAX_USDC_MIN,
  MAX_USD,
  PRO_SOL_MIN,
  PRO_USDC_MIN,
  PRO_USD,
  RECEIVING_ADDRESS,
  USDC_MINT,
  ZCASH_RECEIVING_ADDRESS,
} from "@/lib/billing-public";
import type { PlanId } from "@/lib/plan-catalog";

type PayChain = "solana" | "zcash";

type SolanaProvider = {
  publicKey?: { toString(): string };
  connect: () => Promise<{ publicKey?: { toString(): string } }>;
  signMessage: (message: Uint8Array, display?: string) => Promise<{ signature: Uint8Array } | Uint8Array>;
};

type BillingQuote = {
  zec_usd: number | null;
  zec_pro_min: number | null;
  zec_max_min: number | null;
};

function browserSolana(): SolanaProvider | null {
  const root = window as Window & {
    phantom?: { solana?: SolanaProvider };
    solana?: SolanaProvider;
    solflare?: SolanaProvider;
  };
  return root.phantom?.solana || root.solflare || root.solana || null;
}

function encodeBase58(bytes: Uint8Array): string {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  const digits = [0];
  for (let i = zeros; i < bytes.length; i += 1) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i -= 1) out += alphabet[digits[i]];
  return out;
}

export function UpgradeModal({
  open,
  current,
  expiresAt,
  reason,
  onClose,
  onRedeemed,
}: {
  open: boolean;
  current: PlanId;
  expiresAt: number | null;
  reason?: string;
  onClose: () => void;
  onRedeemed: (message: string) => Promise<void>;
}) {
  const [chain, setChain] = useState<PayChain>("solana");
  const [signature, setSignature] = useState("");
  const [sender, setSender] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [message, setMessage] = useState("");
  const [walletSignature, setWalletSignature] = useState("");
  const [quote, setQuote] = useState<BillingQuote | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [walletReady, setWalletReady] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    setWalletReady(Boolean(browserSolana()));
    fetch("/api/app/billing")
      .then((res) => res.json())
      .then((data) => {
        if (data?.billing) {
          setQuote({
            zec_usd: data.billing.zec_usd ?? null,
            zec_pro_min: data.billing.zec_pro_min ?? null,
            zec_max_min: data.billing.zec_max_min ?? null,
          });
        }
      })
      .catch(() => undefined);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function resetProof() {
    setChallengeId("");
    setMessage("");
    setWalletSignature("");
  }

  async function startConfirmation(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/app/billing/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chain, signature, sender }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not start payment confirmation");
        return;
      }
      setChallengeId(String(data.challenge_id || ""));
      setMessage(String(data.message || ""));
      setWalletSignature("");
    } finally {
      setBusy(false);
    }
  }

  async function signWithWallet() {
    const provider = browserSolana();
    if (!provider || !message) {
      setError("No Solana browser wallet is available. Sign the message in your wallet app and paste the signature.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const connected = await provider.connect();
      const connectedAddress = connected.publicKey?.toString() || provider.publicKey?.toString() || "";
      if (connectedAddress && sender.trim() && connectedAddress !== sender.trim()) {
        setError("Connect the same Solana wallet that sent the payment.");
        return;
      }
      const signed = await provider.signMessage(new TextEncoder().encode(message), "utf8");
      const bytes = signed instanceof Uint8Array ? signed : signed.signature;
      setWalletSignature(encodeBase58(bytes));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wallet signature was cancelled.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmPayment(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/app/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challenge_id: challengeId, wallet_signature: walletSignature }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not verify payment");
        return;
      }
      setSignature("");
      setSender("");
      resetProof();
      await onRedeemed(
        `${data.plan_label} is active until ${new Date(Number(data.expires_at) * 1000).toLocaleString()}.`,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="row">
          <div>
            <div className="kicker">Billing</div>
            <h2 id="upgrade-title" style={{ margin: "6px 0" }}>
              Upgrade Killswitch
            </h2>
            <p className="muted small">
              Current plan: {current === "free" ? "30-Day Free Trial" : current === "pro" ? "Pro" : "Max"}
              {expiresAt ? ` · renews or expires ${new Date(expiresAt * 1000).toLocaleString()}` : ""}
            </p>
            {reason ? <p className="error">{reason}</p> : null}
          </div>
          <button className="btn" type="button" onClick={onClose}>
            Close
          </button>
        </div>

        <div style={{ marginTop: 16 }}>
          <PricingCards
            current={current}
            onChoose={() => {
              document.getElementById("pay-portal")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          />
        </div>

        <section className="section" id="pay-portal" style={{ paddingBottom: 0 }}>
          <h3>Pay for Pro or Max</h3>
          <p className="muted">
            Send a payment, paste the transaction id and the wallet that paid, then sign a one-time confirmation
            with that same wallet. Killswitch activates 30 days only after the signature matches.
          </p>
          <div className="tabs" role="tablist" aria-label="Payment chain" style={{ marginTop: 12 }}>
            <button
              className={`tab${chain === "solana" ? " active" : ""}`}
              type="button"
              role="tab"
              aria-selected={chain === "solana"}
              onClick={() => {
                setChain("solana");
                resetProof();
                setError("");
              }}
            >
              Solana
            </button>
            <button
              className={`tab${chain === "zcash" ? " active" : ""}`}
              type="button"
              role="tab"
              aria-selected={chain === "zcash"}
              onClick={() => {
                setChain("zcash");
                resetProof();
                setError("");
              }}
            >
              Zcash
            </button>
          </div>

          {chain === "solana" ? (
            <div className="stack" style={{ marginTop: 12 }}>
              <div>
                <label>Receiving Solana address</label>
                <div className="copy-row">
                  <code>{RECEIVING_ADDRESS}</code>
                  <CopyButton value={RECEIVING_ADDRESS} />
                </div>
              </div>
              <div>
                <label>Solana USDC mint</label>
                <div className="copy-row">
                  <code>{USDC_MINT}</code>
                  <CopyButton value={USDC_MINT} />
                </div>
              </div>
              <p className="muted small">
                Pro: at least {PRO_USDC_MIN} USDC or {PRO_SOL_MIN} SOL. Max: at least {MAX_USDC_MIN} USDC or {MAX_SOL_MIN}{" "}
                SOL. Each successful payment adds 30 days.
              </p>
            </div>
          ) : (
            <div className="stack" style={{ marginTop: 12 }}>
              <div>
                <label>Receiving Zcash transparent address</label>
                <div className="copy-row">
                  <code>{ZCASH_RECEIVING_ADDRESS}</code>
                  <CopyButton value={ZCASH_RECEIVING_ADDRESS} />
                </div>
              </div>
              <p className="muted small">
                Send transparent ZEC from a t1 address. Pro is ${PRO_USD.toFixed(2)} and Max is ${MAX_USD.toFixed(2)},
                checked against a public ZEC-USD spot price when you confirm.
                {quote?.zec_usd
                  ? ` Current spot is about $${quote.zec_usd.toFixed(2)}. That is about ${quote.zec_pro_min?.toFixed(8)} ZEC for Pro or ${quote.zec_max_min?.toFixed(8)} ZEC for Max.`
                  : " The live ZEC amount is calculated when the payment is checked."}{" "}
                Shielded sends cannot show the paying wallet, so they cannot be redeemed.
              </p>
            </div>
          )}

          {!challengeId ? (
            <form className="form" onSubmit={startConfirmation} style={{ marginTop: 14 }}>
              <div>
                <label>{chain === "solana" ? "Transaction signature" : "Zcash transaction id"}</label>
                <input
                  value={signature}
                  onChange={(event) => setSignature(event.target.value)}
                  placeholder={chain === "solana" ? "Paste the Solana tx signature" : "Paste the 64-character Zcash txid"}
                  required
                />
              </div>
              <div>
                <label>{chain === "solana" ? "Sending wallet address" : "Sending t1 address"}</label>
                <input
                  value={sender}
                  onChange={(event) => setSender(event.target.value)}
                  placeholder={chain === "solana" ? "Solana wallet that sent the payment" : "Transparent Zcash address that paid"}
                  required
                />
              </div>
              {error ? <p className="error">{error}</p> : null}
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? "Checking payment…" : "Check payment and create confirmation"}
              </button>
            </form>
          ) : (
            <form className="form" onSubmit={confirmPayment} style={{ marginTop: 14 }}>
              <div>
                <label>One-time confirmation message</label>
                <textarea value={message} readOnly rows={8} />
                <div className="copy-row" style={{ marginTop: 8 }}>
                  <CopyButton value={message} label="Copy message" />
                </div>
              </div>
              <p className="muted small">
                {chain === "solana"
                  ? "Sign this exact message with the Solana wallet that paid. On a phone, sign it in the wallet app and paste the base58 or hex signature."
                  : "Sign this exact message with the transparent Zcash wallet that paid, using that wallet’s message-signing tool, then paste the base64 or hex signature."}
              </p>
              {chain === "solana" && walletReady ? (
                <button className="btn" type="button" onClick={signWithWallet} disabled={busy}>
                  Sign with connected wallet
                </button>
              ) : null}
              <div>
                <label>Paying-wallet signature</label>
                <input
                  value={walletSignature}
                  onChange={(event) => setWalletSignature(event.target.value)}
                  placeholder={chain === "solana" ? "Paste the base58 or hex signature" : "Paste the base64 or hex signature"}
                  required
                />
              </div>
              {error ? <p className="error">{error}</p> : null}
              <div className="form-actions">
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  {busy ? "Verifying signature…" : "Confirm signature and activate"}
                </button>
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    resetProof();
                    setError("");
                  }}
                >
                  Start over
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
