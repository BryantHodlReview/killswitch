"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { playWatchClick } from "@/lib/dreadAudio";
import type { PlanId } from "@/lib/plan-catalog";
import { chainLabel, nativeUnit } from "@/lib/wallet";
import { AlertRulesPanel } from "./AlertRulesPanel";
import { CopyButton } from "./CopyButton";
import { QesFront } from "./QesFront";
import { SentinelEye } from "./SentinelEye";
import { ThreatGraphPanel } from "./ThreatGraphPanel";
import { TrustBadgeCard } from "./TrustBadgeCard";
import { TelemetryScope } from "./TelemetryScope";
import { UpgradeModal } from "./UpgradeModal";

type Rule = { rule: string; passed?: boolean; severity?: string; detail?: string; observed?: string; op?: string; threshold?: string };
type Bot = {
  id: string;
  name: string;
  label: string | null;
  token: string;
  status: string;
  heartbeat_age_s: number | null;
  timeout_s: number;
  spam_window_s: number;
  spam_threshold: number;
  heartbeat_count: number;
  message: string | null;
  spam_active: boolean;
  kill_switch: string;
  kill_switch_reason: string | null;
  rules: Rule[];
  configured_rules: Rule[];
  alerts: Array<{ id: string; kind: string; message: string; suppressed: boolean; ts: number }>;
};
type Wallet = {
  id: string;
  chain: string;
  address: string;
  max_outflow: number;
  qes_hot_cap: number;
  last_check_at: number | null;
  last_result: {
    snapshot?: { balance?: number; unit?: string; total_outflow?: number; extra?: { nonce?: number; tx_count?: number } };
    checks?: Array<{ passed: boolean; detail: string }>;
    qes?: { exposure: string; grade: string; cap: number; detail: string; balance: number; unit: string };
    velocity?: { status: string; dropRatio: number };
  } | null;
};
type Dashboard = {
  counts: { green: number; warning: number; down: number; pending: number; armed: number };
  bots: Bot[];
  recent_alerts: Array<{ id: string; bot: string; kind: string; message: string; suppressed: boolean; ts: number }>;
  wallets: Wallet[];
  settings: {
    alert_webhook_url: string | null;
    alert_format: string;
    telegram_chat_id: string | null;
    kill_switch_url: string | null;
    kill_switch_secret: string;
  };
  limits: {
    plan: PlanId;
    plan_label: string;
    bots: number;
    used: number;
    wallets: number;
    wallets_used: number;
    unlimited_bots: boolean;
    unlimited_wallets: boolean;
    signed_kill_switch: boolean;
    priority_alerts: boolean;
    expires_at: number | null;
    trial_badge?: string;
    trial_expires_at?: number | null;
    trial_expired?: boolean;
    trial_days_left?: number;
  };
  demo?: boolean;
};

function age(seconds: number | null): string {
  if (seconds == null) return "never";
  if (seconds < 90) return `${Math.round(seconds)}s ago`;
  if (seconds < 5400) return `${Math.round(seconds / 60)}m ago`;
  return `${(seconds / 3600).toFixed(1)}h ago`;
}

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

export function DashboardApp() {
  const router = useRouter();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setErrorState] = useState("");
  const [notice, setNoticeState] = useState("");
  const setError = (value: string) => {
    setErrorState(value);
    if (value) setNoticeState("");
  };
  const setNotice = (value: string) => {
    setNoticeState(value);
    if (value) setErrorState("");
  };
  const [origin, setOrigin] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState("");
  const [auditTick, setAuditTick] = useState(0);

  const load = useCallback(async () => {
    const me = await fetch("/api/auth/me", { cache: "no-store" });
    if (me.status === 401) {
      router.push("/login");
      return;
    }
    const { res, data: body } = await api("/api/app/dashboard");
    if (!res.ok) {
      setError(body.error || "Could not load dashboard");
      return;
    }
    setData(body as Dashboard);
    setAuditTick((tick) => tick + 1);
    setError("");
  }, [router]);

  useEffect(() => {
    setOrigin(window.location.origin);
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  const heartbeatUrl = `${origin}/api/v1/heartbeat`;
  const eventsUrl = `${origin}/api/v1/events`;

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
  }

  if (!data) {
    return <p className="muted" style={{ padding: "32px 0" }}>{error || "Loading dashboard…"}</p>;
  }

  return (
    <div style={{ paddingBottom: 32 }}>
      <div className="app-top">
        <div>
          <div className="kicker">Dashboard</div>
          <h1 style={{ fontSize: 36, margin: "6px 0" }}>Your bots</h1>
          {data.limits.trial_badge ? <div className={`trial-badge${data.limits.trial_expired ? " is-expired" : ""}`}>{data.limits.trial_badge}</div> : null}
          <p className="muted">
            {data.demo
              ? "Demo mode: sample bots in every status. Status refreshes every 5 seconds."
              : `${data.limits.plan_label} plan: ${data.limits.used}/${data.limits.unlimited_bots ? "unlimited" : data.limits.bots} bots · ${data.limits.wallets_used}/${data.limits.unlimited_wallets ? "unlimited" : data.limits.wallets} wallets. Status refreshes every 5 seconds.`}
          </p>
          <p className="qes-dash-bar">
            <span className="qes-hero-tag">QES</span>
            Quantum Exposure Surveillance scans watched wallets for exposed on-chain public keys, alerts when a hot wallet
            exceeds your cap, and dual-signs kill-switch webhooks with X-Killswitch-QES-Sig. Zero private keys · Read-only
            privacy. Watched chains: Solana, Base, Ethereum, Arbitrum, World Chain, BNB Chain, Polygon, Optimism, Avalanche, and Bitcoin. Pro and Max accept Solana and Zcash (ZEC).
          </p>
        </div>
        <div className="app-top-actions">
          <SentinelEye compact />
          <div className="form-actions">
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => {
              if (data.limits.used >= data.limits.bots) {
                setUpgradeReason(
                  data.limits.plan === "pro"
                    ? "Pro tier monitors up to 5 bots. Upgrade to Max for unlimited bots."
                    : "The 30-day free trial monitors 1 bot. Upgrade to Pro for up to 5 bots, or Max for unlimited bots.",
                );
                setShowUpgrade(true);
                return;
              }
              setShowAdd((v) => !v);
            }}
          >
            Add bot
          </button>
          {!data.demo ? (
            <button
              className="btn"
              type="button"
              onClick={() => {
                setUpgradeReason("");
                setShowUpgrade(true);
              }}
            >
              {data.limits.plan === "max" ? "Manage plan" : "Upgrade"}
            </button>
          ) : null}
          <button className="btn" type="button" onClick={logout}>Log out</button>
          </div>
        </div>
      </div>

      {error ? <p className="error">{error}</p> : null}
      {notice && !error ? <p className="success">{notice}</p> : null}

      <QesFront compact />
      <section className="qes-dash" aria-label="QES wallet grades">
        {data.wallets.length === 0 ? (
          <p className="muted small">No watched wallets yet. Add one below to run a QES exposure scan.</p>
        ) : (
          data.wallets.map((wallet) => (
            <div key={wallet.id} className="qes-dash-row">
              <span className={`chain-badge chain-${wallet.chain}`}>{chainLabel(wallet.chain)}</span>
              <span className="mono small">{wallet.address.slice(0, 10)}…</span>
              <span className={`qes-grade qes-${(wallet.last_result?.qes?.grade || "pending").toLowerCase()}`}>
                {wallet.last_result?.qes ? `${wallet.last_result.qes.grade} · ${wallet.last_result.qes.exposure}` : "QES pending check"}
              </span>
            </div>
          ))
        )}
      </section>

      <ThreatGraphPanel onError={setError} onNotice={setNotice} onChange={load} />

      {!data.demo && data.limits.plan !== "max" ? (
        <div className="card upgrade-banner">
          <div>
            <strong>{data.limits.plan === "free" ? "30-Day Free Trial" : "Pro plan"}</strong>
            <p className="muted small" style={{ margin: "4px 0 0" }}>
              {data.limits.plan === "free"
                ? data.limits.trial_expired
                  ? "TRIAL EXPIRED. Monitoring is paused. Upgrade to Pro or Max to keep monitoring active."
                  : "The 30-day free trial includes 1 bot and 1 immutable wallet. Upgrade to Pro for 5 bots, 5 wallets, and signed kill-switch webhooks, or Max for unlimited monitoring and priority alerts."
                : "Pro includes 5 bots, 5 wallets, and signed kill-switch webhooks. Upgrade to Max for unlimited monitoring and priority webhook alerts."}
            </p>
          </div>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => {
              setUpgradeReason("");
              setShowUpgrade(true);
            }}
          >
            Upgrade to {data.limits.plan === "free" ? "Pro" : "Max"}
          </button>
        </div>
      ) : null}

      <UpgradeModal
        open={showUpgrade}
        current={data.limits.plan}
        expiresAt={data.limits.expires_at}
        reason={upgradeReason}
        onClose={() => {
          setShowUpgrade(false);
          setUpgradeReason("");
        }}
        onRedeemed={async (message) => {
          setShowUpgrade(false);
          setUpgradeReason("");
          setNotice(message);
          await load();
        }}
      />

      <TelemetryScope label="Live sentinel telemetry" />

      <section className="stats">
        <div className="card stat"><b style={{ color: "var(--green)" }}>{data.counts.green}</b><span>Green</span></div>
        <div className="card stat"><b style={{ color: "var(--warn)" }}>{data.counts.warning}</b><span>Warning</span></div>
        <div className="card stat"><b style={{ color: "var(--down)" }}>{data.counts.down}</b><span>Down</span></div>
        <div className="card stat"><b style={{ color: "var(--armed)" }}>{data.counts.armed}</b><span>Kill-switch armed</span></div>
      </section>

      {showAdd ? <AddBotForm onCreated={async () => { setShowAdd(false); await load(); }} onError={setError} /> : null}

      <section className="section bot-grid">
        {data.bots.length === 0 ? <div className="card muted">No bots yet. Add one to get a heartbeat token.</div> : null}
        {data.bots.map((bot) => (
          <BotCard
            key={bot.id}
            bot={bot}
            heartbeatUrl={heartbeatUrl}
            eventsUrl={eventsUrl}
            onChange={load}
            onError={setError}
            onNotice={setNotice}
          />
        ))}
      </section>

      <AuditPanel refreshKey={auditTick} />

      <WalletPanel
        wallets={data.wallets}
        bots={data.bots}
        limits={data.limits}
        onUpgrade={(reason) => {
          setUpgradeReason(reason || "");
          setShowUpgrade(true);
        }}
        onChange={load}
        onError={setError}
        onNotice={setNotice}
      />
      <SettingsPanel
        settings={data.settings}
        signedKillSwitch={data.limits.signed_kill_switch}
        priorityAlerts={data.limits.priority_alerts}
        onUpgrade={() => {
          setUpgradeReason("Signed kill-switch webhooks are included with Pro and Max. Upgrade to send HMAC-signed kill-switch signals.");
          setShowUpgrade(true);
        }}
        onChange={load}
        onError={setError}
        onNotice={setNotice}
      />

      <section className="section">
        <h2>Recent alerts</h2>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Time</th><th>Bot</th><th>Kind</th><th>Message</th></tr></thead>
            <tbody>
              {data.recent_alerts.length === 0 ? <tr><td colSpan={4} className="muted">No alerts yet</td></tr> : null}
              {data.recent_alerts.map((alert) => (
                <tr key={alert.id}>
                  <td>{new Date(alert.ts * 1000).toLocaleString()}</td>
                  <td>{alert.bot}</td>
                  <td>{alert.kind}{alert.suppressed ? " (deduped)" : ""}</td>
                  <td>{alert.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function AddBotForm({ onCreated, onError }: { onCreated: () => Promise<void>; onError: (v: string) => void }) {
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [timeoutS, setTimeoutS] = useState(300);
  const [spamWindow, setSpamWindow] = useState(600);
  const [rule, setRule] = useState("mcap_floor");
  const [threshold, setThreshold] = useState("50000");
  const [created, setCreated] = useState<{ token: string; heartbeat_url: string; events_url: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const { res, data } = await api("/api/app/bots", {
      method: "POST",
      body: JSON.stringify({
        name,
        label,
        timeout_s: timeoutS,
        spam_window_s: spamWindow,
        rules: rule ? [{ rule, op: ">=", threshold, severity: "critical" }] : [],
      }),
    });
    if (!res.ok) {
      onError(data.error || "Could not create bot");
      return;
    }
    setCreated({ token: data.token, heartbeat_url: data.heartbeat_url, events_url: data.events_url });
    await onCreated();
  }

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <h2>Add bot</h2>
      <form className="form" onSubmit={submit}>
        <div className="grid-2">
          <div><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} required placeholder="sol-momentum" /></div>
          <div><label>Label</label><input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="SOL momentum bot" /></div>
          <div><label>Stale heartbeat timeout (seconds)</label><input type="number" value={timeoutS} onChange={(e) => setTimeoutS(Number(e.target.value))} /></div>
          <div><label>Spam dedup window (seconds)</label><input type="number" value={spamWindow} onChange={(e) => setSpamWindow(Number(e.target.value))} /></div>
          <div><label>Hard rule name</label><input value={rule} onChange={(e) => setRule(e.target.value)} /></div>
          <div><label>Rule threshold (observed &gt;=)</label><input value={threshold} onChange={(e) => setThreshold(e.target.value)} /></div>
        </div>
        <button className="btn btn-primary" type="submit">Create bot</button>
      </form>
      {created ? (
        <div className="stack" style={{ marginTop: 12 }}>
          <div className="copy-row"><code>{created.token}</code><CopyButton value={created.token} label="Copy token" /></div>
        </div>
      ) : null}
    </section>
  );
}

function BotCard({
  bot, heartbeatUrl, eventsUrl, onChange, onError, onNotice,
}: {
  bot: Bot; heartbeatUrl: string; eventsUrl: string; onChange: () => Promise<void>; onError: (v: string) => void; onNotice: (v: string) => void;
}) {
  const origin = useMemo(() => (typeof window === "undefined" ? "" : window.location.origin), []);
  void origin;
  return (
    <article className={`card bot-card ${bot.status}${bot.kill_switch === "armed" || bot.status === "down" || bot.status === "warning" ? " threat" : ""}`}>
      <div className="row">
        <strong>{bot.label || bot.name}</strong>
        <span className={`pill ${bot.status}`}>{bot.status}</span>
      </div>
      <div className="muted small">{bot.name} · last heartbeat {age(bot.heartbeat_age_s)} · timeout {bot.timeout_s}s · {bot.heartbeat_count} received</div>
      {bot.message ? <p>{bot.message}</p> : null}
      <div className="row" style={{ marginTop: 8 }}>
        <span className={`pill ${bot.kill_switch}`}>{bot.kill_switch === "armed" ? "Kill-switch armed" : "Kill-switch disarmed"}</span>
        {bot.spam_active ? <span className="pill armed">Duplicate spam</span> : null}
      </div>
      {bot.kill_switch_reason ? <p className="small fail">{bot.kill_switch_reason}</p> : null}
      <ul className="list">
        {bot.rules.map((rule) => (
          <li key={rule.rule} className={rule.passed ? "ok" : "fail"}>
            {rule.passed ? "PASS" : "FAIL"} · {rule.rule}
            {rule.detail ? <div className="muted">{rule.detail}</div> : null}
          </li>
        ))}
      </ul>
      <TrustBadgeCard botId={bot.id} compact />
      <AlertRulesPanel botId={bot.id} onError={onError} onNotice={onNotice} />
      <div className="stack" style={{ marginTop: 12 }}>
        <div className="copy-row"><code>{bot.token}</code><CopyButton value={bot.token} label="Token" /></div>
        <div className="copy-row"><code>{heartbeatUrl}</code><CopyButton value={heartbeatUrl} label="Heartbeat URL" /></div>
        <div className="copy-row"><code>{eventsUrl}</code><CopyButton value={eventsUrl} label="Events URL" /></div>
      </div>
      <div className="form-actions" style={{ marginTop: 12 }}>
        {bot.spam_active ? (
          <button className="btn" type="button" onClick={async () => {
            const { res, data } = await api(`/api/app/bots/${bot.id}/spam/clear`, { method: "POST" });
            if (!res.ok) onError(data.error || "Could not clear spam");
            else { onNotice("Spam flag cleared"); await onChange(); }
          }}>Acknowledge spam</button>
        ) : null}
        {bot.kill_switch === "armed" ? (
          <button className="btn" type="button" onClick={async () => {
            const { res, data } = await api(`/api/app/bots/${bot.id}/kill-switch/reset`, { method: "POST" });
            if (!res.ok) onError(data.error || "Could not reset");
            else { onNotice("Kill-switch disarmed"); await onChange(); }
          }}>Disarm kill-switch</button>
        ) : null}
        <button className="btn" type="button" onClick={async () => {
          if (!confirm(`Delete ${bot.name}?`)) return;
          const { res, data } = await api(`/api/app/bots/${bot.id}`, { method: "DELETE" });
          if (!res.ok) onError(data.error || "Could not delete");
          else await onChange();
        }}>Delete</button>
      </div>
    </article>
  );
}

function WalletPanel({
  wallets, bots, limits, onUpgrade, onChange, onError, onNotice,
}: {
  wallets: Wallet[];
  bots: Bot[];
  limits: Dashboard["limits"];
  onUpgrade: (reason?: string) => void;
  onChange: () => Promise<void>;
  onError: (v: string) => void;
  onNotice: (v: string) => void;
}) {
  const [chain, setChain] = useState("solana");
  const [address, setAddress] = useState("");
  const [maxOutflow, setMaxOutflow] = useState("1");
  const [qesCap, setQesCap] = useState("1");
  const [botId, setBotId] = useState("");

  async function add(event: FormEvent) {
    event.preventDefault();
    if (wallets.length >= limits.wallets) {
      const reason =
        limits.plan === "pro"
          ? "Pro tier watches up to 5 wallets. Upgrade to Max for unlimited wallets."
          : "The 30-day free trial watches 1 wallet. Upgrade to Pro for up to 5 wallets, or Max for unlimited wallets.";
      onError(reason);
      onUpgrade(reason);
      return;
    }
    const { res, data } = await api("/api/app/wallets", {
      method: "POST",
      body: JSON.stringify({ chain, address, max_outflow: Number(maxOutflow), qes_hot_cap: Number(qesCap), bot_id: botId || undefined }),
    });
    if (!res.ok) {
      onError(data.error || "Could not add wallet");
      if (String(data.error || "").toLowerCase().includes("upgrade")) onUpgrade(String(data.error));
    } else { playWatchClick(); setAddress(""); onNotice("Wallet added"); await onChange(); }
  }

  const atWalletLimit = wallets.length >= limits.wallets;

  return (
    <section className="section">
      <h2>Read-only wallet watcher</h2>
      <p className="muted">
        Public addresses on 10 live chains only: Solana, Base, Ethereum, Arbitrum, World Chain, BNB Chain, Polygon, Optimism, Avalanche, and Bitcoin. Checks never use private keys.{" "}
        {limits.unlimited_wallets
          ? "Max plan: unlimited wallet watchers."
          : `${limits.plan_label} plan: ${wallets.length}/${limits.wallets} wallets.`}
      </p>
      {atWalletLimit ? (
        <div className="card upgrade-banner">
          <p className="muted" style={{ margin: 0 }}>
            {limits.plan === "pro"
              ? "Pro tier watches up to 5 wallets. Upgrade to Max for unlimited wallets."
              : "The 30-day free trial watches 1 wallet. Upgrade to Pro for up to 5 wallets, or Max for unlimited wallets."}
          </p>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() =>
              onUpgrade(
                limits.plan === "pro"
                  ? "Pro tier watches up to 5 wallets. Upgrade to Max for unlimited wallets."
                  : "The 30-day free trial watches 1 wallet. Upgrade to Pro for up to 5 wallets, or Max for unlimited wallets.",
              )
            }
          >
            Upgrade
          </button>
        </div>
      ) : null}
      <form className="card form" onSubmit={add}>
        <div className="grid-2">
          <div>
            <label>Chain</label>
            <select value={chain} onChange={(e) => setChain(e.target.value)}>
              <option value="solana">Solana</option>
              <option value="base">Base</option>
              <option value="ethereum">Ethereum</option>
              <option value="arbitrum">Arbitrum</option>
              <option value="worldchain">World Chain</option>
              <option value="bnb">BNB Chain</option>
              <option value="polygon">Polygon</option>
              <option value="optimism">Optimism</option>
              <option value="avalanche">Avalanche</option>
              <option value="bitcoin">Bitcoin</option>
            </select>
          </div>
          <div>
            <label>Max outflow cap</label>
            <input value={maxOutflow} onChange={(e) => setMaxOutflow(e.target.value)} />
          </div>
          <div>
            <label>QES hot-wallet cap</label>
            <input value={qesCap} onChange={(e) => setQesCap(e.target.value)} />
          </div>
        </div>
        <div>
          <label>Public address</label>
          <input value={address} onChange={(e) => setAddress(e.target.value)} required placeholder={chain === "solana" ? "Solana address" : chain === "bitcoin" ? "Bitcoin address" : "0x…"} />
        </div>
        {bots.length > 0 ? (
          <div>
            <label>Attach alerts to bot</label>
            <select value={botId} onChange={(e) => setBotId(e.target.value)}>
              <option value="">First bot</option>
              {bots.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
            </select>
          </div>
        ) : null}
        <button className="btn btn-primary" type="submit">Add wallet</button>
      </form>
      <div className="bot-grid" style={{ marginTop: 14 }}>
        {wallets.map((wallet) => (
          <article key={wallet.id} className="card">
            <div className="row"><span className={`chain-badge chain-${wallet.chain}`}>{chainLabel(wallet.chain)}</span><span className="muted small">cap {wallet.max_outflow}</span></div>
            <div className="mono small" style={{ wordBreak: "break-all", marginTop: 8 }}>{wallet.address}</div>
            {wallet.last_result?.snapshot ? (
              <p className="small">Balance {wallet.last_result.snapshot.balance} {wallet.last_result.snapshot.unit} · {wallet.chain === "bitcoin" ? "spent outflow" : "outflow"} {wallet.last_result.snapshot.total_outflow}{(wallet.last_result.snapshot.extra?.tx_count ?? wallet.last_result.snapshot.extra?.nonce) != null ? ` · tx count ${wallet.last_result.snapshot.extra?.tx_count ?? wallet.last_result.snapshot.extra?.nonce}` : ""}</p>
            ) : <p className="muted small">No check yet</p>}
            <div className="security-strip" aria-label="Cybersecurity Status">
              <span>Cybersecurity Status</span>
              <span>QES {wallet.last_result?.qes?.grade || "PENDING"}</span>
              <span>Velocity {wallet.last_result?.velocity?.status || "PENDING"}</span>
              <span>Zero-Key Read-Only</span>
            </div>
            {wallet.last_result?.qes ? (
              <div className="qes-panel">
                <div className="row">
                  <strong>QES Exposure Status</strong>
                  <span className={`qes-grade qes-${wallet.last_result.qes.grade.toLowerCase()}`}>{wallet.last_result.qes.grade}</span>
                </div>
                <p className="small">{wallet.last_result.qes.exposure}</p>
                <p className="muted small">{wallet.last_result.qes.detail}</p>
              </div>
            ) : (
              <p className="muted small">QES status appears after Run Check Now.</p>
            )}
            <label className="small">QES hot-wallet cap ({nativeUnit(wallet.chain)})</label>
            <div className="copy-row">
              <input
                defaultValue={String(wallet.qes_hot_cap ?? 1)}
                aria-label={`QES hot-wallet cap for ${wallet.address}`}
                onBlur={async (event) => {
                  const next = Number(event.currentTarget.value);
                  if (!Number.isFinite(next) || next === Number(wallet.qes_hot_cap)) return;
                  const { res, data } = await api(`/api/app/wallets/${wallet.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ qes_hot_cap: next }),
                  });
                  if (!res.ok) onError(data.error || "Could not save QES cap");
                  else { onNotice("QES hot-wallet cap saved"); await onChange(); }
                }}
              />
            </div>
            {wallet.last_result?.checks?.map((check) => (
              <div key={check.detail} className={check.passed ? "ok small" : "fail small"}>{check.detail}</div>
            ))}
            <div className="form-actions" style={{ marginTop: 10 }}>
              <button className="btn btn-primary" type="button" onClick={async () => {
                playWatchClick();
                onNotice("Checking wallet…");
                const { res, data } = await api(`/api/app/wallets/${wallet.id}/check`, { method: "POST" });
                if (!res.ok) onError(data.error || "Wallet check failed");
                else { onNotice("Wallet check stored"); await onChange(); }
              }}>Run Check Now</button>
              <button className="btn" type="button" onClick={async () => {
                await api(`/api/app/wallets/${wallet.id}`, { method: "DELETE" });
                await onChange();
              }}>Remove</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function AuditPanel({ refreshKey }: { refreshKey: number }) {
  const [events, setEvents] = useState<Array<{ seq: number; event_type: string; redacted_summary: string; entry_hash: string }>>([]);
  const [headHash, setHeadHash] = useState<string | null>(null);
  const [verifyText, setVerifyText] = useState("");

  async function loadAudit() {
    const res = await fetch("/api/audit", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      events: Array<{ seq: number; event_type: string; redacted_summary: string; entry_hash: string }>;
      headHash: string | null;
    };
    setEvents(data.events || []);
    setHeadHash(data.headHash);
  }

  useEffect(() => {
    void loadAudit();
  }, [refreshKey]);

  return (
    <section className="section card">
      <div className="kicker">Cybersecurity & Tamper-Evident Audit Log</div>
      <h2>Security events</h2>
      <p className="muted small">Chain head {headHash ? `${headHash.slice(0, 12)}…` : "none yet"}</p>
      <button
        className="btn"
        type="button"
        onClick={async () => {
          const res = await fetch("/api/audit/verify", { cache: "no-store" });
          const data = (await res.json()) as { valid?: boolean; checkedCount?: number };
          setVerifyText(data.valid ? "CHAIN VERIFIED" : "CHAIN TAMPERED");
          await loadAudit();
        }}
      >
        Verify Chain Integrity
      </button>
      {verifyText ? <p className={verifyText === "CHAIN VERIFIED" ? "success" : "error"}>{verifyText}</p> : null}
      {events.length === 0 ? <p className="muted small">No security events yet.</p> : null}
      <ul className="list">
        {events.map((event) => (
          <li key={event.seq}>
            <span className="mono small">#{event.seq}</span> {event.event_type} · {event.redacted_summary}
          </li>
        ))}
      </ul>
    </section>
  );
}

function SettingsPanel({
  settings, signedKillSwitch, priorityAlerts, onUpgrade, onChange, onError, onNotice,
}: {
  settings: Dashboard["settings"];
  signedKillSwitch: boolean;
  priorityAlerts: boolean;
  onUpgrade: () => void;
  onChange: () => Promise<void>;
  onError: (v: string) => void;
  onNotice: (v: string) => void;
}) {
  const [alertUrl, setAlertUrl] = useState(settings.alert_webhook_url || "");
  const [format, setFormat] = useState(settings.alert_format || "generic");
  const [chatId, setChatId] = useState(settings.telegram_chat_id || "");
  const [killUrl, setKillUrl] = useState(settings.kill_switch_url || "");

  useEffect(() => {
    setAlertUrl(settings.alert_webhook_url || "");
    setFormat(settings.alert_format || "generic");
    setChatId(settings.telegram_chat_id || "");
    setKillUrl(settings.kill_switch_url || "");
  }, [settings]);

  async function save(event: FormEvent) {
    event.preventDefault();
    const { res, data } = await api("/api/app/settings", {
      method: "PUT",
      body: JSON.stringify({
        alert_webhook_url: alertUrl,
        alert_format: format,
        telegram_chat_id: chatId,
        kill_switch_url: killUrl,
      }),
    });
    if (!res.ok) onError(data.error || "Could not save settings");
    else { onNotice("Settings saved"); await onChange(); }
  }

  return (
    <section className="section">
      <h2>Alerts and signed kill-switch</h2>
      <p className="muted">
        {priorityAlerts
          ? "Max plan: priority webhook alerts use a 60-second cooldown."
          : "Standard alert cooldown is 15 minutes. Max unlocks priority webhook alerts."}
        {" "}
        {signedKillSwitch
          ? "Signed kill-switch webhooks are enabled on this plan."
          : "Signed kill-switch webhooks are included with Pro and Max."}
      </p>
      {!signedKillSwitch ? (
        <div className="card upgrade-banner">
          <p className="muted" style={{ margin: 0 }}>Upgrade to Pro or Max to send HMAC-signed kill-switch webhooks.</p>
          <button className="btn btn-primary" type="button" onClick={onUpgrade}>Upgrade</button>
        </div>
      ) : null}
      <form className="card form" onSubmit={save}>
        <div>
          <label>Alert webhook URL</label>
          <input value={alertUrl} onChange={(e) => setAlertUrl(e.target.value)} placeholder="https://example.com/hooks/killswitch" />
        </div>
        <div className="grid-2">
          <div>
            <label>Alert format</label>
            <select value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="generic">Generic JSON</option>
              <option value="telegram">Telegram Bot API</option>
              <option value="discord">Discord webhook</option>
            </select>
          </div>
          <div>
            <label>Telegram chat id (optional)</label>
            <input value={chatId} onChange={(e) => setChatId(e.target.value)} />
          </div>
        </div>
        <div>
          <label>Kill-switch webhook URL</label>
          <input value={killUrl} onChange={(e) => setKillUrl(e.target.value)} placeholder="https://example.com/hooks/kill" />
        </div>
        <div>
          <label>HMAC-SHA256 signing secret</label>
          <div className="copy-row"><code>{settings.kill_switch_secret}</code><CopyButton value={settings.kill_switch_secret} /></div>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" type="submit">Save settings</button>
          <button className="btn" type="button" onClick={async () => {
            const { res, data } = await api("/api/app/alerts/test", { method: "POST" });
            if (!res.ok) onError(data.error || "Test alert failed");
            else onNotice(data.ok ? "Test alert delivered" : "Test alert sent; receiver did not return success");
          }}>Send Test Alert</button>
          <button className="btn btn-danger" type="button" disabled={!signedKillSwitch} onClick={async () => {
            playWatchClick();
            const { res, data } = await api("/api/app/kill-switch/test", { method: "POST" });
            if (!res.ok) {
              onError(data.error || "Test kill-switch failed");
              if (res.status === 403) onUpgrade();
            } else onNotice(data.ok ? "Signed kill-switch delivered" : "Kill-switch sent; receiver did not return success");
          }}>Test Kill-Switch</button>
        </div>
      </form>
    </section>
  );
}
