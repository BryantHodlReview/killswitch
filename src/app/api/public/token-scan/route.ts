import { clientIp, json, publicQesRateLimit, rateLimit, readJson } from "@/lib/http";
import { rejectIfSecretLeak } from "@/lib/security-http";
import { runTokenScan, validateTokenScanTarget } from "@/lib/token-scan";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!rateLimit(`public-token-scan:ip:${ip}`, publicQesRateLimit(), 10 * 60_000)) {
    return json(
      { error: "Too many public token scans. Wait a few minutes and try again.", code: "RATE_LIMITED" },
      429,
      { "Retry-After": "600" },
    );
  }
  try {
    const body = await readJson(request);
    const leak = await rejectIfSecretLeak(null, body);
    if (leak) return leak;
    const target = validateTokenScanTarget(String(body.chain || ""), String(body.address || ""));
    if (!target.ok) return json({ error: target.error }, 400);
    const scan = await runTokenScan(target.chain, target.address);
    return json(scan);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Token scan failed";
    if (/JSON|Body too large|object required/i.test(message)) {
      return json({ error: message }, 400);
    }
    return json({ error: "Token scan upstream is temporarily unavailable. Try again shortly." }, 503);
  }
}
