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

function parseIpv6(ip: string): number[] | null {
  const raw = ip.toLowerCase().split("%")[0];
  if (!raw.includes(":")) return null;
  const halves = raw.split("::");
  if (halves.length > 2) return null;

  const parseHalf = (half: string): number[] | null => {
    if (!half) return [];
    const parts = half.split(":");
    const out: number[] = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (part.includes(".")) {
        if (i !== parts.length - 1 || !isIP(part) || part.includes(":")) return null;
        const nums = part.split(".").map(Number);
        out.push(((nums[0] << 8) | nums[1]) >>> 0, ((nums[2] << 8) | nums[3]) >>> 0);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
      out.push(Number.parseInt(part, 16));
    }
    return out;
  };

  const head = parseHalf(halves[0] || "");
  const tail = halves.length === 2 ? parseHalf(halves[1] || "") : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const fill = 8 - head.length - tail.length;
  if (fill < 0) return null;
  return [...head, ...Array(fill).fill(0), ...tail];
}

function ipv4FromEmbedded(hextets: number[]): string | null {
  const dotted = () => `${hextets[6] >> 8}.${hextets[6] & 0xff}.${hextets[7] >> 8}.${hextets[7] & 0xff}`;
  const prefixZero = hextets.slice(0, 5).every((part) => part === 0);
  if (prefixZero && hextets[5] === 0xffff) return dotted();
  if (hextets.slice(0, 6).every((part) => part === 0) && !(hextets[6] === 0 && hextets[7] <= 1)) {
    return dotted();
  }
  if (hextets[0] === 0x64 && hextets[1] === 0xff9b && hextets.slice(2, 6).every((part) => part === 0)) {
    return dotted();
  }
  return null;
}

function isPrivateIpv4(ip: string): boolean {
  if (!isIP(ip) || ip.includes(":")) return true;
  return (
    inCidr(ip, "0.0.0.0/8") ||
    inCidr(ip, "10.0.0.0/8") ||
    inCidr(ip, "100.64.0.0/10") ||
    inCidr(ip, "127.0.0.0/8") ||
    inCidr(ip, "169.254.0.0/16") ||
    inCidr(ip, "172.16.0.0/12") ||
    inCidr(ip, "192.168.0.0/16")
  );
}

export function isPrivateIp(ip: string): boolean {
  const host = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (isIP(host) === 4) return isPrivateIpv4(host);
  const hextets = parseIpv6(host);
  if (!hextets) return true;
  const embedded = ipv4FromEmbedded(hextets);
  if (embedded) return isPrivateIpv4(embedded);
  if (hextets.every((part) => part === 0)) return true;
  if (hextets.slice(0, 7).every((part) => part === 0) && hextets[7] === 1) return true;
  const first = hextets[0];
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xffc0) === 0xfec0) return true;
  if ((first & 0xff00) === 0xff00) return true;
  return false;
}

export type UrlCheck = { ok: true; url: URL; addresses: string[] } | { ok: false; error: string };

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
    return { ok: true, url, addresses: [host] };
  }
  try {
    const records = await lookup(host, { all: true, verbatim: true });
    if (records.length === 0) return { ok: false, error: "Webhook host did not resolve" };
    if (!opts.allowPrivate && records.some((record) => isPrivateIp(record.address))) {
      return { ok: false, error: "Webhook URL must not target a private address" };
    }
    return { ok: true, url, addresses: records.map((record) => record.address) };
  } catch {
    return { ok: false, error: "Webhook host did not resolve" };
  }
}

export function allowPrivateWebhooks(): boolean {
  if (process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS === "0") return false;
  return process.env.NODE_ENV !== "production" || process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS === "1";
}
