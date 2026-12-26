import type { QesGrade } from "./qes";
import {
  chainLabel,
  isBitcoinAddress,
  isEvmAddress,
  isSolanaAddress,
  type Chain,
} from "./wallet";

export const EVM_QUICK_CHAINS: Chain[] = [
  "ethereum",
  "base",
  "arbitrum",
  "worldchain",
  "bnb",
  "polygon",
  "optimism",
  "avalanche",
];

export function detectPublicChain(address: string): Chain | null {
  const trimmed = address.trim();
  if (isEvmAddress(trimmed)) return "ethereum";
  if (isBitcoinAddress(trimmed)) return "bitcoin";
  if (isSolanaAddress(trimmed)) return "solana";
  return null;
}

export function shareOnXText(chain: string, tier: QesGrade): string {
  return `Just ran a read-only Quantum Exposure Surveillance (QES) scan on my ${chainLabel(chain)} wallet via @killswitch5bot — Exposure: ${tier}. No wallet connect, zero keys. Link in bio on @killswitch5bot.`;
}

export function shareOnXUrl(chain: string, tier: QesGrade): string {
  return `https://x.com/intent/tweet?text=${encodeURIComponent(shareOnXText(chain, tier))}`;
}
