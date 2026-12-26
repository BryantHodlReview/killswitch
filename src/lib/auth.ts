import { sql, sqlOne } from "./db";
import {
  hashPassword,
  newId,
  nowSeconds,
  randomToken,
  sha256Hex,
  verifyPassword,
} from "./ids";
import { newTrialWindow, recordTrialEmail } from "./trial";
import { normalizeEmail, validateEmail, validatePassword } from "./validate";

export const SESSION_COOKIE = "ks_session";
const SESSION_TTL_S = 60 * 60 * 24 * 14;

export type User = {
  id: string;
  email: string;
  is_demo: boolean;
};

type UserRow = User & { password_salt: string; password_hash: string };

export async function createUser(emailRaw: string, password: string, isDemo = false): Promise<User> {
  const email = normalizeEmail(emailRaw);
  const emailErr = validateEmail(email);
  if (emailErr && !isDemo) throw new Error(emailErr);
  const passErr = validatePassword(password);
  if (passErr) throw new Error(passErr);
  const existing = await sqlOne("select id from users where email = $1", [email]);
  if (existing) throw new Error("An account with that email already exists");
  const { salt, hash } = hashPassword(password);
  const id = newId();
  const created = nowSeconds();
  const trial = isDemo ? { startedAt: null, expiresAt: null } : newTrialWindow(created);
  await sql(
    `insert into users (id, email, password_salt, password_hash, is_demo, created_at, trial_started_at, trial_expires_at, requirements_accepted_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, email, salt, hash, isDemo, created, trial.startedAt, trial.expiresAt, isDemo ? null : created],
  );
  if (!isDemo) await recordTrialEmail(id, email, created);
  await sql(
    "insert into user_settings (user_id, kill_switch_secret, alert_format, alert_cooldown_s) values ($1,$2,'generic',900)",
    [id, randomToken(32)],
  );
  return { id, email, is_demo: isDemo };
}

export async function authenticate(emailRaw: string, password: string): Promise<User | null> {
  const email = normalizeEmail(emailRaw);
  const row = await sqlOne<UserRow>(
    "select id, email, is_demo, password_salt, password_hash from users where email = $1",
    [email],
  );
  if (!row) return null;
  if (!verifyPassword(password, row.password_salt, row.password_hash)) return null;
  return { id: row.id, email: row.email, is_demo: row.is_demo };
}

export async function createSession(userId: string): Promise<string> {
  const token = randomToken(32);
  const now = nowSeconds();
  await sql(
    "insert into sessions (id, user_id, token_hash, expires_at, created_at) values ($1,$2,$3,$4,$5)",
    [newId(), userId, sha256Hex(token), now + SESSION_TTL_S, now],
  );
  return token;
}

export async function destroySession(token: string | undefined): Promise<void> {
  if (!token) return;
  await sql("delete from sessions where token_hash = $1", [sha256Hex(token)]);
}

export async function userFromToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const row = await sqlOne<User & { expires_at: number }>(
    `select u.id, u.email, u.is_demo, s.expires_at
     from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1`,
    [sha256Hex(token)],
  );
  if (!row) return null;
  if (row.expires_at < nowSeconds()) {
    await sql("delete from sessions where token_hash = $1", [sha256Hex(token)]);
    return null;
  }
  return { id: row.id, email: row.email, is_demo: row.is_demo };
}

export function sessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_S}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function cookieSecure(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return new URL(request.url).protocol === "https:";
}

export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return undefined;
}

export async function requireUser(request: Request): Promise<User | Response> {
  const user = await userFromToken(readCookie(request, SESSION_COOKIE));
  if (!user) {
    return Response.json({ error: "Sign in required" }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  }
  return user;
}

export function isUser(value: User | Response): value is User {
  return !(value instanceof Response);
}
