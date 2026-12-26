import { MAX_BODY_BYTES } from "./validate";

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", ...headers },
  });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) throw new Error("Body too large");
  if (!raw.trim()) return {};
  const data = JSON.parse(raw) as unknown;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("JSON object required");
  return data as Record<string, unknown>;
}

export function bearerToken(request: Request): string {
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return (request.headers.get("x-killswitch-token") || "").trim();
}

const hits = new Map<string, number[]>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}

export function resetRateLimits(): void {
  hits.clear();
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "0.0.0.0";
  return request.headers.get("x-real-ip")?.trim() || "0.0.0.0";
}

export function clientKey(_request: Request, extra = ""): string {
  return extra || "anon";
}

export function authRateLimit(): number {
  const configured = Number(process.env.KILLSWITCH_AUTH_RATE_LIMIT || "");
  if (Number.isFinite(configured) && configured > 0) return configured;
  return process.env.VITEST === "true" ? 1000 : 20;
}

export function heartbeatIpRateLimit(): number {
  const configured = Number(process.env.KILLSWITCH_HEARTBEAT_RATE_LIMIT || "");
  if (Number.isFinite(configured) && configured > 0) return configured;
  return process.env.VITEST === "true" ? 5000 : 120;
}

export function publicQesRateLimit(): number {
  const configured = Number(process.env.KILLSWITCH_PUBLIC_QES_RATE_LIMIT || "");
  if (Number.isFinite(configured) && configured > 0) return configured;
  return process.env.VITEST === "true" ? 1000 : 15;
}

export function threatGraphRateLimit(): number {
  const configured = Number(process.env.KILLSWITCH_THREAT_GRAPH_RATE_LIMIT || "");
  if (Number.isFinite(configured) && configured > 0) return configured;
  return process.env.VITEST === "true" ? 1000 : 6;
}

export function rateLimited(retryAfterS = 60): Response {
  return json({ error: "Too many requests", code: "AUTH_RATE_LIMITED" }, 429, {
    "Retry-After": String(retryAfterS),
  });
}
