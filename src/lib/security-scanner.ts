export type SecretCategory =
  | "openai_or_anthropic_key"
  | "aws_access_key"
  | "github_token"
  | "evm_private_key"
  | "solana_keypair"
  | "mnemonic_phrase";

export type SecretHit = { category: SecretCategory };

const TX_HASH_FIELDS = new Set([
  "tx",
  "txid",
  "tx_hash",
  "txhash",
  "transaction",
  "transaction_hash",
  "signature",
  "tx_signature",
  "hash",
  "fingerprint",
]);

const OPENAI_OR_ANTHROPIC = /\bsk-(?:ant-)?[A-Za-z0-9_-]{16,}\b/;
const AWS_KEY = /\bAKIA[0-9A-Z]{16}\b/;
const GITHUB_TOKEN = /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/;
const EVM_PRIVATE_KEY = /\b0x[a-fA-F0-9]{64}\b/;
const WORD = /^[a-z]+$/;

function mnemonicCategory(value: string): boolean {
  const words = value.trim().toLowerCase().split(/\s+/);
  if (words.length !== 12 && words.length !== 24) return false;
  return words.every((word) => WORD.test(word) && word.length >= 3 && word.length <= 8);
}

function solanaKeypair(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 64) return false;
  return value.every((item) => Number.isInteger(item) && Number(item) >= 0 && Number(item) <= 255);
}

function scanText(value: string, field: string | null): SecretHit | null {
  if (OPENAI_OR_ANTHROPIC.test(value)) return { category: "openai_or_anthropic_key" };
  if (AWS_KEY.test(value)) return { category: "aws_access_key" };
  if (GITHUB_TOKEN.test(value)) return { category: "github_token" };
  const txField = field != null && TX_HASH_FIELDS.has(field.toLowerCase());
  if (!txField && EVM_PRIVATE_KEY.test(value)) return { category: "evm_private_key" };
  if (mnemonicCategory(value)) return { category: "mnemonic_phrase" };
  return null;
}

export function scanForSecrets(value: unknown, field: string | null = null): SecretHit | null {
  if (typeof value === "string") return scanText(value, field);
  if (solanaKeypair(value)) return { category: "solana_keypair" };
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = scanForSecrets(item, field);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const hit = scanForSecrets(nested, key);
      if (hit) return hit;
    }
  }
  return null;
}

export function secretLeakResponse(category: SecretCategory): { error: string; code: string; category: SecretCategory } {
  return {
    error: "SECRET_LEAK_BLOCKED",
    code: "SECRET_LEAK_BLOCKED",
    category,
  };
}
