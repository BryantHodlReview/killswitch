const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BOT_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateEmail(email: string): string | null {
  if (!EMAIL_RE.test(email) || email.length > 200) return "Enter a valid email address";
  return null;
}

export function validatePassword(password: string): string | null {
  if (password.length < 8) return "Password must be at least 8 characters";
  if (password.length > 200) return "Password is too long";
  return null;
}

export function validateBotName(name: string): string | null {
  if (!BOT_NAME_RE.test(name)) return "Bot name must be 1-63 letters, numbers, dots, dashes, or underscores";
  return null;
}

export function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export {
  FREE_BOT_LIMIT,
  FREE_WALLET_LIMIT,
  MAX_BOT_LIMIT,
  MAX_WALLET_LIMIT,
  PRO_BOT_LIMIT,
  PRO_WALLET_LIMIT,
} from "./plan-catalog";
export const MAX_WALLETS = 50;
export const MAX_RULES = 20;
export const MAX_BODY_BYTES = 64 * 1024;
