import { recordSecurityEvent } from "./audit";
import { json } from "./http";
import { scanForSecrets, secretLeakResponse } from "./security-scanner";

export async function rejectIfSecretLeak(userId: string | null, payload: unknown): Promise<Response | null> {
  const hit = scanForSecrets(payload);
  if (!hit) return null;
  await recordSecurityEvent(
    userId,
    "SECRET_LEAK_BLOCKED",
    `SECRET_LEAK_BLOCKED category=${hit.category}`,
  );
  return json(secretLeakResponse(hit.category), 400);
}
