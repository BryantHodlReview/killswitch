import { isUser, requireUser } from "@/lib/auth";
import { getThreatGraph } from "@/lib/threat-graph";
import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  return json(await getThreatGraph(user.id));
}
