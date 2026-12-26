import { createHash, createPublicKey, verify } from "node:crypto";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { base58Decode, base58Encode } from "./base58";

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const ZCASH_P2PKH_VERSION = Buffer.from([0x1c, 0xb8]);
const ZCASH_MESSAGE_MAGIC = "Zcash Signed Message:\n";

export function decodeSolanaPublicKey(address: string): Buffer | null {
  const decoded = base58Decode(address.trim());
  if (!decoded || decoded.length !== 32) return null;
  return Buffer.from(decoded);
}

function decodeHexSignature(value: string, expectedLength: number): Buffer | null {
  if (!/^[0-9a-fA-F]+$/.test(value) || value.length !== expectedLength * 2) return null;
  return Buffer.from(value, "hex");
}

function decodeBase64Signature(value: string, expectedLength: number): Buffer | null {
  if (!/^[A-Za-z0-9+/=]+$/.test(value)) return null;
  const decoded = Buffer.from(value, "base64");
  return decoded.length === expectedLength ? decoded : null;
}

function decodeBase58Signature(value: string, expectedLength: number): Buffer | null {
  const decoded = base58Decode(value);
  return decoded && decoded.length === expectedLength ? Buffer.from(decoded) : null;
}

export function parseFlexibleSignature(
  raw: string,
  expectedLength: number,
  prefer: "base58" | "base64" = "base58",
): Buffer | null {
  const value = raw.trim().replace(/\s+/g, "");
  if (!value) return null;
  const order =
    prefer === "base64"
      ? [decodeBase64Signature, decodeHexSignature, decodeBase58Signature]
      : [decodeBase58Signature, decodeHexSignature, decodeBase64Signature];
  for (const decode of order) {
    const decoded = decode(value, expectedLength);
    if (decoded) return decoded;
  }
  return null;
}

export function verifySolanaMessage(address: string, message: string, signatureRaw: string): boolean {
  const publicKey = decodeSolanaPublicKey(address);
  const signature = parseFlexibleSignature(signatureRaw, 64, "base58");
  if (!publicKey || !signature) return false;
  try {
    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, publicKey]),
      format: "der",
      type: "spki",
    });
    return verify(null, Buffer.from(message, "utf8"), key, signature);
  } catch {
    return false;
  }
}

function sha256(data: Buffer): Buffer {
  return createHash("sha256").update(data).digest();
}

function hash160(data: Buffer): Buffer {
  return createHash("ripemd160").update(sha256(data)).digest();
}

function base58CheckEncode(payload: Buffer): string {
  const checksum = sha256(sha256(payload)).subarray(0, 4);
  return base58Encode(Buffer.concat([payload, checksum]));
}

function base58CheckDecode(value: string): Buffer | null {
  const decoded = base58Decode(value);
  if (!decoded || decoded.length < 5) return null;
  const payload = Buffer.from(decoded.subarray(0, decoded.length - 4));
  const checksum = Buffer.from(decoded.subarray(decoded.length - 4));
  const expected = sha256(sha256(payload)).subarray(0, 4);
  if (!checksum.equals(expected)) return null;
  return payload;
}

export function isZcashTransparentAddress(address: string): boolean {
  const payload = base58CheckDecode(address.trim());
  return Boolean(payload && payload.length === 22 && payload.subarray(0, 2).equals(ZCASH_P2PKH_VERSION));
}

export function zcashAddressFromPublicKey(publicKey: Uint8Array): string {
  return base58CheckEncode(Buffer.concat([ZCASH_P2PKH_VERSION, hash160(Buffer.from(publicKey))]));
}

function compactSize(length: number): Buffer {
  if (length < 253) return Buffer.from([length]);
  if (length <= 0xffff) {
    const out = Buffer.alloc(3);
    out[0] = 253;
    out.writeUInt16LE(length, 1);
    return out;
  }
  throw new Error("Message is too long to sign.");
}

export function zcashMessageHash(message: string): Buffer {
  const magic = Buffer.from(ZCASH_MESSAGE_MAGIC, "utf8");
  const body = Buffer.from(message, "utf8");
  const preimage = Buffer.concat([compactSize(magic.length), magic, compactSize(body.length), body]);
  return sha256(sha256(preimage));
}

export function verifyZcashMessage(address: string, message: string, signatureRaw: string): boolean {
  if (!isZcashTransparentAddress(address)) return false;
  const signature = parseFlexibleSignature(signatureRaw, 65, "base64");
  if (!signature) return false;
  const header = signature[0];
  if (header < 27 || header > 34) return false;
  const recovery = (header - 27) & 3;
  const compressed = header >= 31;
  try {
    const recovered = secp256k1.recoverPublicKey(
      Buffer.concat([Buffer.from([recovery]), signature.subarray(1)]),
      zcashMessageHash(message),
      { prehash: false },
    );
    const point = secp256k1.Point.fromBytes(recovered);
    const publicKey = point.toBytes(compressed);
    return zcashAddressFromPublicKey(publicKey) === address.trim();
  } catch {
    return false;
  }
}

export function paymentConfirmationMessage(input: {
  email: string;
  userId: string;
  chain: "solana" | "zcash";
  txId: string;
  payer: string;
  nonce: string;
  expiresAt: number;
}): string {
  return [
    "Killswitch payment confirmation",
    `Account: ${input.email}`,
    `Account id: ${input.userId}`,
    `Chain: ${input.chain}`,
    `Transaction: ${input.txId}`,
    `Paying wallet: ${input.payer}`,
    `Nonce: ${input.nonce}`,
    `Expires: ${Math.floor(input.expiresAt)}`,
  ].join("\n");
}
