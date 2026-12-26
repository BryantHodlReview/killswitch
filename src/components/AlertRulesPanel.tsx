"use client";

import { FormEvent, useEffect, useState } from "react";

type MaskedAlerts = {
  configured: boolean;
  source: string;
  discord: { configured: boolean; preview: string | null };
  telegram: { configured: boolean; preview: string | null; chatId: string | null };
  note: string | null;
};

type AutoTripRules = {
  heartbeatTimeoutSec: number;
  drainVelocityThresholdPct: number;
  autoTripOnStale: boolean;
  autoTripOnDrain: boolean;
  autoTripOnThreatGraphCritical: boolean;
};

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, {
    cache: "no-store",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

export function AlertRulesPanel({
  botId,
  onError,
  onNotice,
}: {
  botId: string;
  onError: (value: string) => void;
  onNotice: (value: string) => void;
}) {
  const [alerts, setAlerts] = useState<MaskedAlerts | null>(null);
  const [rules, setRules] = useState<AutoTripRules | null>(null);
  const [discordUrl, setDiscordUrl] = useState("");
  const [telegramToken, setTelegramToken] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [note, setNote] = useState("");
  const [accountDefault, setAccountDefault] = useState(false);
  const [heartbeatTimeoutSec, setHeartbeatTimeoutSec] = useState(300);
  const [drainVelocityThresholdPct, setDrainVelocityThresholdPct] = useState(35);
  const [autoTripOnStale, setAutoTripOnStale] = useState(false);
  const [autoTripOnDrain, setAutoTripOnDrain] = useState(true);
  const [autoTripOnThreatGraphCritical, setAutoTripOnThreatGraphCritical] = useState(false);
  const [channelStatus, setChannelStatus] = useState<{ kind: "ok" | "warn" | "error"; text: string } | null>(null);
  const [rulesStatus, setRulesStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  function failChannels(message: string) {
    setChannelStatus({ kind: "error", text: message });
    onError(message);
  }

  function failRules(message: string) {
    setRulesStatus({ kind: "error", text: message });
    onError(message);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [alertRes, rulesRes] = await Promise.all([
        api(`/api/bots/${botId}/alerts`),
        api(`/api/bots/${botId}/rules`),
      ]);
      if (cancelled) return;
      if (alertRes.res.ok) {
        const next = alertRes.data as MaskedAlerts;
        setAlerts(next);
        setTelegramChatId(next.telegram.chatId || "");
        setNote(next.note || "");
      }
      if (rulesRes.res.ok) {
        const next = rulesRes.data as AutoTripRules;
        setRules(next);
        setHeartbeatTimeoutSec(next.heartbeatTimeoutSec);
        setDrainVelocityThresholdPct(next.drainVelocityThresholdPct);
        setAutoTripOnStale(next.autoTripOnStale);
        setAutoTripOnDrain(next.autoTripOnDrain);
        setAutoTripOnThreatGraphCritical(next.autoTripOnThreatGraphCritical);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [botId]);

  async function saveRules(event: FormEvent) {
    event.preventDefault();
    setChannelStatus(null);
    const { res, data } = await api(`/api/bots/${botId}/rules`, {
      method: "PUT",
      body: JSON.stringify({
        heartbeatTimeoutSec,
        drainVelocityThresholdPct,
        autoTripOnStale,
        autoTripOnDrain,
        autoTripOnThreatGraphCritical,
      }),
    });
    if (!res.ok) {
      failRules(data.error || "Could not save auto-trip rules");
      return;
    }
    setRules(data as AutoTripRules);
    setRulesStatus({ kind: "ok", text: "Auto-trip rules saved" });
    onNotice("Auto-trip rules saved");
  }

  async function saveAlerts(event: FormEvent) {
    event.preventDefault();
    setRulesStatus(null);
    const body: Record<string, unknown> = { note, accountDefault };
    if (discordUrl.trim()) body.discordWebhookUrl = discordUrl.trim();
    if (telegramToken.trim()) body.telegramBotToken = telegramToken.trim();
    if (telegramChatId.trim()) body.telegramChatId = telegramChatId.trim();
    const { res, data } = await api(`/api/bots/${botId}/alerts`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      failChannels(data.error || "Could not save alert channels");
      return;
    }
    setAlerts(data as MaskedAlerts);
    setDiscordUrl("");
    setTelegramToken("");
    setChannelStatus({ kind: "ok", text: "Alert channels saved" });
    onNotice("Alert channels saved");
  }

  async function sendTest() {
    setRulesStatus(null);
    const { res, data } = await api(`/api/bots/${botId}/alerts/test`, { method: "POST" });
    if (!res.ok) {
      failChannels(data.error || "Test alert failed");
      return;
    }
    const text = data.ok ? "Test alert delivered" : "Test alert sent; a channel did not return success";
    setChannelStatus({ kind: data.ok ? "ok" : "warn", text });
    onNotice(text);
  }

  return (
    <section className="alert-rules-panel" aria-label="Alert Channels and Auto-Trip Rules">
      <h3>Alert Channels & Auto-Trip Rules</h3>
      <p className="muted small">
        Discord webhooks are limited to discord.com and discordapp.com. Telegram always posts to api.telegram.org.
        Saved webhook URLs and bot tokens are shown only as masked previews.
      </p>
      <form className="form" onSubmit={saveAlerts}>
        <div>
          <label>Discord webhook URL</label>
          <input
            value={discordUrl}
            onChange={(e) => setDiscordUrl(e.target.value)}
            placeholder={alerts?.discord.preview || "https://discord.com/api/webhooks/..."}
            autoComplete="off"
          />
          {alerts?.discord.preview ? <div className="muted small">Saved: {alerts.discord.preview}</div> : null}
        </div>
        <div className="grid-2">
          <div>
            <label>Telegram bot token</label>
            <input
              value={telegramToken}
              onChange={(e) => setTelegramToken(e.target.value)}
              placeholder={alerts?.telegram.preview || "123456:ABC..."}
              autoComplete="off"
            />
            {alerts?.telegram.preview ? <div className="muted small">Saved: {alerts.telegram.preview}</div> : null}
          </div>
          <div>
            <label>Telegram chat ID</label>
            <input value={telegramChatId} onChange={(e) => setTelegramChatId(e.target.value)} placeholder="-1001234567890" />
          </div>
        </div>
        <div>
          <label>Note</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ops channel" />
        </div>
        <label className="check-row">
          <input type="checkbox" checked={accountDefault} onChange={(e) => setAccountDefault(e.target.checked)} />
          <span>Use as account default for bots without their own channels</span>
        </label>
        <div className="form-actions">
          <button className="btn btn-primary" type="submit">
            Save Alert Channels
          </button>
          <button className="btn" type="button" onClick={() => void sendTest()}>
            Send Test Alert
          </button>
        </div>
        {channelStatus ? (
          <p className={channelStatus.kind === "ok" ? "panel-ok" : channelStatus.kind === "warn" ? "panel-warn" : "error"}>
            {channelStatus.text}
          </p>
        ) : null}
      </form>
      <form className="form" onSubmit={saveRules} style={{ marginTop: 12 }}>
        <div className="grid-2">
          <div>
            <label>Heartbeat timeout (seconds)</label>
            <input
              type="number"
              min={30}
              max={86400}
              value={heartbeatTimeoutSec}
              onChange={(e) => setHeartbeatTimeoutSec(Number(e.target.value))}
            />
          </div>
          <div>
            <label>Drain velocity threshold (%)</label>
            <input
              type="number"
              min={5}
              max={90}
              value={drainVelocityThresholdPct}
              onChange={(e) => setDrainVelocityThresholdPct(Number(e.target.value))}
            />
          </div>
        </div>
        <label className="check-row">
          <input type="checkbox" checked={autoTripOnStale} onChange={(e) => setAutoTripOnStale(e.target.checked)} />
          <span>Auto-trip on stale heartbeat</span>
        </label>
        <label className="check-row">
          <input type="checkbox" checked={autoTripOnDrain} onChange={(e) => setAutoTripOnDrain(e.target.checked)} />
          <span>Auto-trip on drain velocity spike</span>
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={autoTripOnThreatGraphCritical}
            onChange={(e) => setAutoTripOnThreatGraphCritical(e.target.checked)}
          />
          <span>Auto-trip on Threat-Graph CRITICAL</span>
        </label>
        {rules ? (
          <p className="muted small">
            Active: timeout {rules.heartbeatTimeoutSec}s · drain {rules.drainVelocityThresholdPct}% · stale{" "}
            {rules.autoTripOnStale ? "on" : "off"} · drain trip {rules.autoTripOnDrain ? "on" : "off"} · threat-graph{" "}
            {rules.autoTripOnThreatGraphCritical ? "on" : "off"}
          </p>
        ) : null}
        <div className="form-actions">
          <button className="btn btn-primary" type="submit">
            Save Rules
          </button>
        </div>
        {rulesStatus ? <p className={rulesStatus.kind === "ok" ? "panel-ok" : "error"}>{rulesStatus.text}</p> : null}
      </form>
    </section>
  );
}
