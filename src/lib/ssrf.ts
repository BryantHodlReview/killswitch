import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata"]);

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function inCidr(ip: string, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/");
  const bits = Number(bitsRaw);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

export function isPrivateIp(ip: string): boolean {
  if (ip === "::1" || ip === "0.0.0.0") return true;
  if (ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
  if (ip.includes(":")) {
    if (ip.startsWith("::ffff:")) return isPrivateIp(ip.slice(7));
    return false;
  }
  if (!isIP(ip)) return true;
  return (
    inCidr(ip, "0.0.0.0/8") ||
    inCidr(ip, "10.0.0.0/8") ||
    inCidr(ip, "127.0.0.0/8") ||
    inCidr(ip, "169.254.0.0/16") ||
    inCidr(ip, "172.16.0.0/12") ||
    inCidr(ip, "192.168.0.0/16") ||
    inCidr(ip, "100.64.0.0/10")
  );
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string };

export async function assertSafeWebhookUrl(
  raw: string,
  opts: { allowPrivate?: boolean } = {},
): Promise<UrlCheck> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "Webhook URL is not valid" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "Webhook URL must be http or https" };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Webhook URL must not include credentials" };
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!opts.allowPrivate && BLOCKED_HOSTS.has(host)) {
    return { ok: false, error: "Webhook URL host is not allowed" };
  }
  if (isIP(host)) {
    if (!opts.allowPrivate && isPrivateIp(host)) {
      return { ok: false, error: "Webhook URL must not target a private address" };
    }
    return { ok: true, url };
  }
  try {
    const records = await lookup(host, { all: true });
    if (records.length === 0) return { ok: false, error: "Webhook host did not resolve" };
    if (!opts.allowPrivate && records.some((r) => isPrivateIp(r.address))) {
      return { ok: false, error: "Webhook URL must not target a private address" };
    }
  } catch {
    return { ok: false, error: "Webhook host did not resolve" };
  }
  return { ok: true, url };
}

export function allowPrivateWebhooks(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS === "1";
}
