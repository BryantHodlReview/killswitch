"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CopyButton } from "./CopyButton";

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
  last_check_at: number | null;
  last_result: { snapshot?: { balance?: number; unit?: string; total_outflow?: number }; checks?: Array<{ passed: boolean; detail: string }> } | null;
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
  limits: { bots: number; used: number };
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
          <p className="muted">
            {data.demo
              ? "Demo mode: sample bots in every status. Status refreshes every 5 seconds."
              : `Free tier: ${data.limits.used}/${data.limits.bots} bot. Status refreshes every 5 seconds.`}
          </p>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" type="button" onClick={() => setShowAdd((v) => !v)} disabled={data.limits.used >= data.limits.bots}>
            Add bot
          </button>
          <button className="btn" type="button" onClick={logout}>Log out</button>
        </div>
      </div>

      {error ? <p className="error">{error}</p> : null}
      {notice && !error ? <p className="success">{notice}</p> : null}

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

      <WalletPanel wallets={data.wallets} bots={data.bots} onChange={load} onError={setError} onNotice={setNotice} />
      <SettingsPanel settings={data.settings} onChange={load} onError={setError} onNotice={setNotice} />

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
    <article className={`card bot-card ${bot.status}`}>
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
  wallets, bots, onChange, onError, onNotice,
}: {
  wallets: Wallet[]; bots: Bot[]; onChange: () => Promise<void>; onError: (v: string) => void; onNotice: (v: string) => void;
}) {
  const [chain, setChain] = useState("solana");
  const [address, setAddress] = useState("");
  const [maxOutflow, setMaxOutflow] = useState("1");
  const [botId, setBotId] = useState("");

  async function add(event: FormEvent) {
    event.preventDefault();
    const { res, data } = await api("/api/app/wallets", {
      method: "POST",
      body: JSON.stringify({ chain, address, max_outflow: Number(maxOutflow), bot_id: botId || undefined }),
    });
    if (!res.ok) onError(data.error || "Could not add wallet");
    else { setAddress(""); onNotice("Wallet added"); await onChange(); }
  }

  return (
    <section className="section">
      <h2>Read-only wallet watcher</h2>
      <p className="muted">Public Solana and Base addresses only. Checks never use private keys.</p>
      <form className="card form" onSubmit={add}>
        <div className="grid-2">
          <div>
            <label>Chain</label>
            <select value={chain} onChange={(e) => setChain(e.target.value)}>
              <option value="solana">Solana</option>
              <option value="base">Base</option>
            </select>
          </div>
          <div>
            <label>Max outflow cap</label>
            <input value={maxOutflow} onChange={(e) => setMaxOutflow(e.target.value)} />
          </div>
        </div>
        <div>
          <label>Public address</label>
          <input value={address} onChange={(e) => setAddress(e.target.value)} required placeholder={chain === "solana" ? "Solana address" : "0x…"} />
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
            <div className="row"><strong>{wallet.chain}</strong><span className="muted small">cap {wallet.max_outflow}</span></div>
            <div className="mono small" style={{ wordBreak: "break-all", marginTop: 8 }}>{wallet.address}</div>
            {wallet.last_result?.snapshot ? (
              <p className="small">Balance {wallet.last_result.snapshot.balance} {wallet.last_result.snapshot.unit} · outflow {wallet.last_result.snapshot.total_outflow}</p>
            ) : <p className="muted small">No check yet</p>}
            {wallet.last_result?.checks?.map((check) => (
              <div key={check.detail} className={check.passed ? "ok small" : "fail small"}>{check.detail}</div>
            ))}
            <div className="form-actions" style={{ marginTop: 10 }}>
              <button className="btn btn-primary" type="button" onClick={async () => {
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

function SettingsPanel({
  settings, onChange, onError, onNotice,
}: {
  settings: Dashboard["settings"]; onChange: () => Promise<void>; onError: (v: string) => void; onNotice: (v: string) => void;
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
          <button className="btn btn-danger" type="button" onClick={async () => {
            const { res, data } = await api("/api/app/kill-switch/test", { method: "POST" });
            if (!res.ok) onError(data.error || "Test kill-switch failed");
            else onNotice(data.ok ? "Signed kill-switch delivered" : "Kill-switch sent; receiver did not return success");
          }}>Test Kill-Switch</button>
        </div>
      </form>
    </section>
  );
}
