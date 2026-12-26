/**
 * Killswitch drop-in bot SDK.
 * MIT License. Zero dependencies. Node 18+.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type KillswitchClientOptions = {
  baseUrl: string;
  apiKey: string;
  botId: string;
};

export type HeartbeatMetrics = Record<string, unknown> & {
  status?: string;
  message?: string;
};

export type KillswitchClient = {
  botId: string;
  heartbeat: (metrics?: HeartbeatMetrics) => Promise<Record<string, unknown>>;
  verifyWebhookSignature: (
    rawBody: string,
    signatureHeader: string,
    secret: string,
    timestamp?: string,
  ) => boolean;
  startHeartbeatLoop: (
    intervalMs: number,
    getMetrics: () => HeartbeatMetrics | Promise<HeartbeatMetrics>,
  ) => () => void;
};

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

export function formatHeartbeatPayload(botId: string, metrics: HeartbeatMetrics = {}): Record<string, unknown> {
  return {
    status: metrics.status ?? "ok",
    message: metrics.message ?? `heartbeat from ${botId}`,
    ...metrics,
    bot_id: botId,
  };
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
  timestamp?: string,
): boolean {
  if (!rawBody || !signatureHeader || !secret) return false;
  const provided = signatureHeader.startsWith("sha256=") ? signatureHeader.slice("sha256=".length) : signatureHeader;
  const signed = timestamp ? `${timestamp}.${rawBody}` : rawBody;
  const expected = createHmac("sha256", secret).update(signed).digest("hex");
  const left = Buffer.from(expected);
  const right = Buffer.from(provided);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function createKillswitchClient(options: KillswitchClientOptions): KillswitchClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const apiKey = options.apiKey;
  const botId = options.botId;

  async function heartbeat(metrics: HeartbeatMetrics = {}): Promise<Record<string, unknown>> {
    const response = await fetch(`${baseUrl}/api/v1/heartbeat`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(formatHeartbeatPayload(botId, metrics)),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new Error(typeof payload.error === "string" ? payload.error : `Heartbeat failed (${response.status})`);
    }
    return payload;
  }

  function startHeartbeatLoop(
    intervalMs: number,
    getMetrics: () => HeartbeatMetrics | Promise<HeartbeatMetrics>,
  ): () => void {
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      const metrics = await getMetrics();
      await heartbeat(metrics);
    };
    void tick();
    const timer = setInterval(() => {
      void tick();
    }, Math.max(1000, intervalMs));
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }

  return {
    botId,
    heartbeat,
    verifyWebhookSignature,
    startHeartbeatLoop,
  };
}
