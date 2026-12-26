import { sqlOne } from "./db";

export const KILLSWITCH_VERSION = "2.1.0";

export type PublicStatus = {
  version: "2.1.0";
  status: "OPERATIONAL" | "DEGRADED";
  checkedAt: string;
  uptimeSec: number;
  subsystems: {
    database: "ok" | "error";
    qesScanner: "10 chains configured";
    threatGraph: "active";
    alertDispatcher: "Discord + Telegram + Signed Webhook";
    auditChain: "SHA-256 hash-chained";
    secretLeakGuard: "active";
  };
  telemetry: {
    publicQesScansRecorded: number;
    chainsSupported: 10;
  };
};

async function checkDatabase(): Promise<"ok" | "error"> {
  try {
    const row = await sqlOne<{ ok: number }>("select 1 as ok");
    return Number(row?.ok) === 1 ? "ok" : "error";
  } catch {
    return "error";
  }
}

async function recordedPublicQesScans(): Promise<number> {
  const stats = await sqlOne<{ total_recorded: number }>(
    "select total_recorded from public_qes_feed_stats where id = 1",
  );
  if (stats && Number.isFinite(Number(stats.total_recorded))) {
    return Number(stats.total_recorded);
  }
  const live = await sqlOne<{ c: number }>("select count(*)::int as c from public_qes_feed");
  return Number(live?.c ?? 0);
}

export async function getPublicStatus(): Promise<PublicStatus> {
  const database = await checkDatabase();
  let publicQesScansRecorded = 0;
  if (database === "ok") {
    try {
      publicQesScansRecorded = await recordedPublicQesScans();
    } catch {
      publicQesScansRecorded = 0;
    }
  }
  return {
    version: KILLSWITCH_VERSION,
    status: database === "ok" ? "OPERATIONAL" : "DEGRADED",
    checkedAt: new Date().toISOString(),
    uptimeSec: process.uptime(),
    subsystems: {
      database,
      qesScanner: "10 chains configured",
      threatGraph: "active",
      alertDispatcher: "Discord + Telegram + Signed Webhook",
      auditChain: "SHA-256 hash-chained",
      secretLeakGuard: "active",
    },
    telemetry: {
      publicQesScansRecorded,
      chainsSupported: 10,
    },
  };
}
