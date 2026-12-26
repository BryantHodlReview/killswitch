import {
  isSimulateScenario,
  runDrainSimulation,
  runSecretSimulation,
  runThreatGraphSimulation,
} from "@/lib/attack-simulator";
import { clientIp, json, publicQesRateLimit, rateLimit, readJson } from "@/lib/http";
import { rejectIfSecretLeak } from "@/lib/security-http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!rateLimit(`public-simulate:ip:${ip}`, publicQesRateLimit(), 10 * 60_000)) {
    return json(
      { error: "Too many sandbox simulations. Wait a few minutes and try again.", code: "RATE_LIMITED" },
      429,
      { "Retry-After": "600" },
    );
  }
  try {
    const body = await readJson(request);
    const scenario = String(body.scenario || "");
    if (!isSimulateScenario(scenario)) {
      return json({ error: "scenario must be drain, secret, or threat-graph" }, 400);
    }
    switch (scenario) {
      case "drain": {
        const leak = await rejectIfSecretLeak(null, body);
        if (leak) return leak;
        return json(runDrainSimulation());
      }
      case "secret":
        return json(runSecretSimulation().body, 400);
      case "threat-graph": {
        const leak = await rejectIfSecretLeak(null, body);
        if (leak) return leak;
        return json(runThreatGraphSimulation());
      }
      default: {
        const exhaustive: never = scenario;
        return json({ error: `Unhandled scenario ${exhaustive}` }, 400);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Simulation failed";
    if (/JSON|Body too large|object required/i.test(message)) {
      return json({ error: message }, 400);
    }
    return json({ error: "Simulation failed" }, 500);
  }
}
