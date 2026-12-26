import { bitcoinAddressKind, type NativeUnit, type WalletSnapshot } from "./wallet";

export type QesGrade = "LOW" | "ELEVATED" | "HIGH";

export type QesExposure =
  | "PUBKEY EXPOSED (Ed25519)"
  | "PUBKEY EXPOSED (secp256k1)"
  | "PUBKEY EXPOSED (Taproot / P2TR)"
  | "PUBKEY EXPOSED (spent output)"
  | "HASH-SHIELDED (0 outgoing tx)"
  | "HASH-SHIELDED (0 spends)";

export type QesReport = {
  exposure: QesExposure;
  exposed: boolean;
  nonce: number | null;
  balance: number;
  unit: NativeUnit;
  cap: number;
  grade: QesGrade;
  detail: string;
};

export const DEFAULT_QES_HOT_CAP = 1;

function bitcoinExposure(snapshot: WalletSnapshot): { exposure: QesExposure; exposed: boolean; nonce: number | null } {
  const spentRaw = snapshot.extra?.spent_txo_count;
  const spent = typeof spentRaw === "number" && Number.isFinite(spentRaw) ? spentRaw : 0;
  if (bitcoinAddressKind(snapshot.address) === "taproot") {
    return { exposure: "PUBKEY EXPOSED (Taproot / P2TR)", exposed: true, nonce: spent };
  }
  if (spent > 0) return { exposure: "PUBKEY EXPOSED (spent output)", exposed: true, nonce: spent };
  return { exposure: "HASH-SHIELDED (0 spends)", exposed: false, nonce: spent };
}

export function evaluateQes(snapshot: WalletSnapshot, cap: number): QesReport {
  const hotCap = Number.isFinite(cap) && cap >= 0 ? cap : DEFAULT_QES_HOT_CAP;
  const nonceRaw = snapshot.extra?.nonce;
  const nonce = typeof nonceRaw === "number" && Number.isFinite(nonceRaw) ? nonceRaw : null;
  let exposure: QesExposure;
  let exposed: boolean;
  let reportNonce: number | null;
  switch (snapshot.chain) {
    case "solana":
      exposure = "PUBKEY EXPOSED (Ed25519)";
      exposed = true;
      reportNonce = null;
      break;
    case "bitcoin": {
      const btc = bitcoinExposure(snapshot);
      exposure = btc.exposure;
      exposed = btc.exposed;
      reportNonce = btc.nonce;
      break;
    }
    case "base":
    case "ethereum":
    case "arbitrum":
    case "worldchain":
    case "bnb":
    case "polygon":
    case "optimism":
    case "avalanche":
      exposed = (nonce ?? 0) > 0;
      exposure = exposed ? "PUBKEY EXPOSED (secp256k1)" : "HASH-SHIELDED (0 outgoing tx)";
      reportNonce = nonce;
      break;
    default: {
      const exhaustive: never = snapshot.chain;
      throw new Error(`Unsupported chain ${exhaustive}`);
    }
  }
  let grade: QesGrade = "LOW";
  if (exposed && snapshot.balance > hotCap) grade = "HIGH";
  else if (exposed) grade = "ELEVATED";
  const detail =
    grade === "HIGH"
      ? `${exposure}: balance ${snapshot.balance} ${snapshot.unit} exceeds QES hot-wallet cap ${hotCap} ${snapshot.unit}`
      : `${exposure}: balance ${snapshot.balance} ${snapshot.unit}, cap ${hotCap} ${snapshot.unit}, grade ${grade}`;
  return {
    exposure,
    exposed,
    nonce: reportNonce,
    balance: snapshot.balance,
    unit: snapshot.unit,
    cap: hotCap,
    grade,
    detail,
  };
}
