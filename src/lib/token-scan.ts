import { isEvmAddress, isSolanaAddress } from "./wallet";

export const TOKEN_SCAN_CHAINS = [
  "solana",
  "ethereum",
  "base",
  "arbitrum",
  "bsc",
  "polygon",
  "optimism",
  "avalanche",
] as const;

export type TokenScanChain = (typeof TOKEN_SCAN_CHAINS)[number];
export type TokenRiskGrade = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type LiveField<T> = T | "Unavailable (upstream timeout)";

export const UNAVAILABLE = "Unavailable (upstream timeout)" as const;
const FETCH_TIMEOUT_MS = 6000;

const GOPLUS_CHAIN_ID: Record<Exclude<TokenScanChain, "solana">, string> = {
  ethereum: "1",
  bsc: "56",
  polygon: "137",
  optimism: "10",
  base: "8453",
  arbitrum: "42161",
  avalanche: "43114",
};

const DEXSCREENER_CHAIN_ID: Record<TokenScanChain, string> = {
  solana: "solana",
  ethereum: "ethereum",
  base: "base",
  arbitrum: "arbitrum",
  bsc: "bsc",
  polygon: "polygon",
  optimism: "optimism",
  avalanche: "avalanche",
};

export type TokenScanFinding = {
  severity: TokenRiskGrade;
  text: string;
};

export type TokenScanResult = {
  chain: TokenScanChain;
  address: string;
  grade: TokenRiskGrade;
  findings: TokenScanFinding[];
  market: {
    symbol: LiveField<string>;
    name: LiveField<string>;
    priceUsd: LiveField<string>;
    liquidityUsd: LiveField<number>;
    volumeUsd24h: LiveField<number>;
    fdv: LiveField<number>;
    dex: LiveField<string>;
  };
  security: Record<string, LiveField<string | number | boolean>>;
  shareText: string;
  shareUrl: string;
  scannedAt: string;
};

type FetchLike = typeof fetch;

let fetchImpl: FetchLike = fetch;

export function setTokenScanFetchForTests(next: FetchLike | null): void {
  fetchImpl = next ?? fetch;
}

export function normalizeTokenScanChain(raw: string): TokenScanChain | null {
  const value = raw.trim().toLowerCase();
  if (value === "bnb" || value === "binance") return "bsc";
  return (TOKEN_SCAN_CHAINS as readonly string[]).includes(value) ? (value as TokenScanChain) : null;
}

export function validateTokenScanTarget(
  chainRaw: string,
  addressRaw: string,
): { ok: true; chain: TokenScanChain; address: string } | { ok: false; error: string } {
  const chain = normalizeTokenScanChain(chainRaw);
  if (!chain) {
    return {
      ok: false,
      error: "Chain must be solana, ethereum, base, arbitrum, bsc, polygon, optimism, or avalanche",
    };
  }
  const address = addressRaw.trim();
  if (chain === "solana") {
    if (!isSolanaAddress(address)) return { ok: false, error: "Invalid Solana mint address" };
    return { ok: true, chain, address };
  }
  if (!isEvmAddress(address)) return { ok: false, error: "Invalid EVM contract address" };
  return { ok: true, chain, address: address.toLowerCase() };
}

function isUnavailable(value: unknown): value is typeof UNAVAILABLE {
  return value === UNAVAILABLE;
}

async function fetchJson(url: string): Promise<{ ok: true; data: unknown } | { ok: false }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": "Killswitch/2.2" },
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false };
    return { ok: true, data: await response.json() };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function flagOn(value: unknown): boolean | null {
  if (value === true || value === 1 || value === "1") return true;
  if (value === false || value === 0 || value === "0") return false;
  return null;
}

function pickDexPair(payload: unknown, chain: TokenScanChain, address: string): Record<string, unknown> | null {
  const root = asRecord(payload);
  const pairs = Array.isArray(root?.pairs) ? root.pairs : [];
  const wantedChain = DEXSCREENER_CHAIN_ID[chain];
  const wanted = address.toLowerCase();
  const matched = pairs
    .map((item) => asRecord(item))
    .filter((pair): pair is Record<string, unknown> => {
      if (!pair) return false;
      if (String(pair.chainId || "") !== wantedChain) return false;
      const base = asRecord(pair.baseToken);
      const quote = asRecord(pair.quoteToken);
      return (
        String(base?.address || "").toLowerCase() === wanted || String(quote?.address || "").toLowerCase() === wanted
      );
    });
  matched.sort((a, b) => (num(asRecord(b.liquidity)?.usd) ?? -1) - (num(asRecord(a.liquidity)?.usd) ?? -1));
  return matched[0] ?? null;
}

function authorityActive(value: unknown): boolean | null {
  if (value == null) return false;
  if (typeof value === "string") return value.trim() !== "" && value !== "11111111111111111111111111111111";
  if (typeof value === "object") return true;
  return null;
}

function topHolderPct(holders: unknown): number | null {
  if (!Array.isArray(holders) || holders.length === 0) return null;
  const first = asRecord(holders[0]);
  const pct = num(first?.pct) ?? num(first?.percent);
  if (pct == null) return null;
  return pct <= 1 ? pct * 100 : pct;
}

function hasPermanentDelegate(report: Record<string, unknown> | null, summary: Record<string, unknown> | null): boolean | null {
  const extensions = asRecord(report?.token_extensions) ?? asRecord(report?.tokenExtensions);
  if (extensions) {
    const delegate = extensions.permanentDelegate ?? extensions.permanent_delegate;
    if (delegate) return true;
  }
  const risks = [
    ...(Array.isArray(report?.risks) ? report.risks : []),
    ...(Array.isArray(summary?.risks) ? summary.risks : []),
  ];
  if (risks.some((risk) => /permanent delegate/i.test(String(asRecord(risk)?.name || risk)))) return true;
  if (report || summary) return false;
  return null;
}

function transferFeePct(report: Record<string, unknown> | null): number | null {
  const fee = asRecord(report?.transferFee) ?? asRecord(report?.transfer_fee);
  if (!fee) return report ? 0 : null;
  return num(fee.pct) ?? num(fee.percent) ?? 0;
}

function gradeFromFindings(findings: TokenScanFinding[]): TokenRiskGrade {
  if (findings.some((item) => item.severity === "CRITICAL")) return "CRITICAL";
  if (findings.some((item) => item.severity === "HIGH")) return "HIGH";
  if (findings.some((item) => item.severity === "MEDIUM")) return "MEDIUM";
  return "LOW";
}

export function shareTokenRiskText(input: {
  chain: TokenScanChain;
  symbol: string;
  grade: TokenRiskGrade;
  finding: string;
}): string {
  return `Killswitch token risk scan via @killswitch5bot — ${input.symbol} on ${input.chain}: ${input.grade}. ${input.finding} No wallet connect, zero keys. Link in bio on @killswitch5bot.`;
}

export function shareTokenRiskUrl(text: string): string {
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
}

function marketFromDex(
  dexOk: boolean,
  pair: Record<string, unknown> | null,
  address: string,
): TokenScanResult["market"] {
  if (!dexOk || !pair) {
    return {
      symbol: UNAVAILABLE,
      name: UNAVAILABLE,
      priceUsd: UNAVAILABLE,
      liquidityUsd: UNAVAILABLE,
      volumeUsd24h: UNAVAILABLE,
      fdv: UNAVAILABLE,
      dex: UNAVAILABLE,
    };
  }
  const base = asRecord(pair.baseToken);
  const quote = asRecord(pair.quoteToken);
  const token =
    String(base?.address || "").toLowerCase() === address.toLowerCase() ? base : quote ?? base;
  return {
    symbol: str(token?.symbol) ?? UNAVAILABLE,
    name: str(token?.name) ?? UNAVAILABLE,
    priceUsd: str(pair.priceUsd) ?? (num(pair.priceUsd) != null ? String(pair.priceUsd) : UNAVAILABLE),
    liquidityUsd: num(asRecord(pair.liquidity)?.usd) ?? UNAVAILABLE,
    volumeUsd24h: num(asRecord(pair.volume)?.h24) ?? UNAVAILABLE,
    fdv: num(pair.fdv) ?? UNAVAILABLE,
    dex: str(pair.dexId) ?? UNAVAILABLE,
  };
}

function addFinding(findings: TokenScanFinding[], severity: TokenRiskGrade, text: string): void {
  if (findings.some((item) => item.text === text)) return;
  findings.push({ severity, text });
}

function roundPct(value: number): number {
  return Math.round(value * 100) / 100;
}

async function scanSolana(address: string): Promise<TokenScanResult> {
  const [dex, summary, report] = await Promise.all([
    fetchJson(`https://api.dexscreener.com/latest/dex/tokens/${address}`),
    fetchJson(`https://api.rugcheck.xyz/v1/tokens/${address}/report/summary`),
    fetchJson(`https://api.rugcheck.xyz/v1/tokens/${address}/report`),
  ]);
  const pair = dex.ok ? pickDexPair(dex.data, "solana", address) : null;
  const market = marketFromDex(dex.ok, pair, address);
  const summaryRow = summary.ok ? asRecord(summary.data) : null;
  const reportRow = report.ok ? asRecord(report.data) : null;
  const findings: TokenScanFinding[] = [];
  const security: TokenScanResult["security"] = {};

  const mintActive = reportRow ? authorityActive(reportRow.mintAuthority ?? asRecord(reportRow.token)?.mintAuthority) : null;
  const freezeActive = reportRow
    ? authorityActive(reportRow.freezeAuthority ?? asRecord(reportRow.token)?.freezeAuthority)
    : null;
  const permanentDelegate = hasPermanentDelegate(reportRow, summaryRow);
  const feePct = transferFeePct(reportRow);
  const lpLocked = num(summaryRow?.lpLockedPct) ?? num(reportRow?.lpLockedPct);
  const holderPct = topHolderPct(reportRow?.topHolders);

  security.mintAuthority = mintActive == null ? UNAVAILABLE : mintActive ? "active" : "revoked";
  security.freezeAuthority = freezeActive == null ? UNAVAILABLE : freezeActive ? "active" : "revoked";
  security.permanentDelegate = permanentDelegate == null ? UNAVAILABLE : permanentDelegate;
  security.transferFeePct = feePct == null ? UNAVAILABLE : feePct;
  security.lpLockedPct = lpLocked == null ? UNAVAILABLE : roundPct(lpLocked);
  security.topHolderPct = holderPct == null ? UNAVAILABLE : roundPct(holderPct);

  if (mintActive === true) addFinding(findings, "CRITICAL", "Mint authority still active — issuer can mint unlimited tokens");
  if (freezeActive === true) addFinding(findings, "HIGH", "Freeze authority still active — issuer can freeze token accounts");
  if (permanentDelegate === true) addFinding(findings, "CRITICAL", "Permanent delegate enabled");
  if (feePct != null && feePct > 0) addFinding(findings, feePct >= 10 ? "CRITICAL" : "HIGH", `Transfer fee is ${feePct}%`);
  if (holderPct != null && holderPct >= 50) {
    addFinding(findings, "CRITICAL", `Top holder controls ${holderPct.toFixed(0)}% of supply`);
  } else if (holderPct != null && holderPct >= 25) {
    addFinding(findings, "HIGH", `Top holder controls ${holderPct.toFixed(0)}% of supply`);
  } else if (holderPct != null && holderPct >= 15) {
    addFinding(findings, "MEDIUM", `Top holder controls ${holderPct.toFixed(0)}% of supply`);
  }
  if (lpLocked != null && lpLocked < 50) addFinding(findings, "HIGH", `Only ${lpLocked.toFixed(0)}% of LP is locked`);
  else if (lpLocked != null && lpLocked < 80) addFinding(findings, "MEDIUM", `LP locked is ${lpLocked.toFixed(0)}%`);

  const risks = [
    ...(Array.isArray(reportRow?.risks) ? reportRow.risks : []),
    ...(Array.isArray(summaryRow?.risks) ? summaryRow.risks : []),
  ];
  for (const risk of risks) {
    const row = asRecord(risk);
    const name = str(row?.name) || str(row?.description);
    if (!name) continue;
    const level = String(row?.level || "").toLowerCase();
    if (level === "danger" || level === "critical") addFinding(findings, "CRITICAL", name);
    else if (level === "warn" || level === "warning") addFinding(findings, "MEDIUM", name);
  }

  if (!dex.ok || !pair) addFinding(findings, "MEDIUM", "DexScreener pool data is Unavailable (upstream timeout)");
  if (!summary.ok && !report.ok) addFinding(findings, "MEDIUM", "RugCheck security data is Unavailable (upstream timeout)");

  if (findings.length === 0) {
    addFinding(findings, "LOW", "Mint & freeze revoked, 0% tax");
  }

  const grade = gradeFromFindings(findings);
  const symbol = isUnavailable(market.symbol) ? "token" : market.symbol;
  const shareText = shareTokenRiskText({
    chain: "solana",
    symbol,
    grade,
    finding: `${findings[0]?.text || "No critical token-control flags found"}.`,
  });
  return {
    chain: "solana",
    address,
    grade,
    findings,
    market,
    security,
    shareText,
    shareUrl: shareTokenRiskUrl(shareText),
    scannedAt: new Date().toISOString(),
  };
}

async function scanEvm(chain: Exclude<TokenScanChain, "solana">, address: string): Promise<TokenScanResult> {
  const chainId = GOPLUS_CHAIN_ID[chain];
  const [dex, goplus] = await Promise.all([
    fetchJson(`https://api.dexscreener.com/latest/dex/tokens/${address}`),
    fetchJson(`https://api.gopluslabs.io/api/v1/token_security/${chainId}?contract_addresses=${address}`),
  ]);
  const pair = dex.ok ? pickDexPair(dex.data, chain, address) : null;
  const market = marketFromDex(dex.ok, pair, address);
  const result = goplus.ok ? asRecord(asRecord(goplus.data)?.result) : null;
  const token = result ? asRecord(result[address] ?? result[address.toLowerCase()]) : null;
  const findings: TokenScanFinding[] = [];
  const security: TokenScanResult["security"] = {};

  const honeypot = token ? flagOn(token.is_honeypot) : null;
  const buyTax = token ? num(token.buy_tax) : null;
  const sellTax = token ? num(token.sell_tax) : null;
  const mintable = token ? flagOn(token.is_mintable) : null;
  const proxy = token ? flagOn(token.is_proxy) : null;
  const ownerChange = token ? flagOn(token.owner_change_balance) : null;
  const hiddenOwner = token ? flagOn(token.hidden_owner) : null;
  const holderPct = token ? topHolderPct(token.holders) : null;
  const buyTaxPct = buyTax == null ? null : buyTax <= 1 ? buyTax * 100 : buyTax;
  const sellTaxPct = sellTax == null ? null : sellTax <= 1 ? sellTax * 100 : sellTax;

  security.honeypot = honeypot == null ? UNAVAILABLE : honeypot;
  security.buyTaxPct = buyTaxPct == null ? UNAVAILABLE : buyTaxPct;
  security.sellTaxPct = sellTaxPct == null ? UNAVAILABLE : sellTaxPct;
  security.mintable = mintable == null ? UNAVAILABLE : mintable;
  security.proxy = proxy == null ? UNAVAILABLE : proxy;
  security.ownerCanChangeBalance = ownerChange == null ? UNAVAILABLE : ownerChange;
  security.hiddenOwner = hiddenOwner == null ? UNAVAILABLE : hiddenOwner;
  security.topHolderPct = holderPct == null ? UNAVAILABLE : roundPct(holderPct);
  security.liquidityUsd = market.liquidityUsd;

  if (honeypot === true) addFinding(findings, "CRITICAL", "Honeypot flag is set — sells may be blocked");
  if (mintable === true) addFinding(findings, "CRITICAL", "Mint authority still active — issuer can mint unlimited tokens");
  if (ownerChange === true) addFinding(findings, "CRITICAL", "Owner can change balances");
  if (hiddenOwner === true) addFinding(findings, "CRITICAL", "Hidden owner detected");
  if (buyTaxPct != null && buyTaxPct > 0) {
    addFinding(findings, buyTaxPct >= 10 ? "CRITICAL" : "HIGH", `Buy tax is ${buyTaxPct}%`);
  }
  if (sellTaxPct != null && sellTaxPct > 0) {
    addFinding(findings, sellTaxPct >= 10 ? "CRITICAL" : "HIGH", `Sell tax is ${sellTaxPct}%`);
  }
  if (proxy === true) addFinding(findings, "HIGH", "Proxy contract — implementation can change");
  if (holderPct != null && holderPct >= 50) {
    addFinding(findings, "CRITICAL", `Top holder controls ${holderPct.toFixed(0)}% of supply`);
  } else if (holderPct != null && holderPct >= 25) {
    addFinding(findings, "HIGH", `Top holder controls ${holderPct.toFixed(0)}% of supply`);
  } else if (holderPct != null && holderPct >= 15) {
    addFinding(findings, "MEDIUM", `Top holder controls ${holderPct.toFixed(0)}% of supply`);
  }
  if (!dex.ok || !pair) addFinding(findings, "MEDIUM", "DexScreener pool data is Unavailable (upstream timeout)");
  if (!goplus.ok || !token) addFinding(findings, "MEDIUM", "GoPlus security data is Unavailable (upstream timeout)");

  if (findings.length === 0) {
    addFinding(findings, "LOW", "No honeypot flag, mint disabled, 0% tax");
  }

  const grade = gradeFromFindings(findings);
  const symbol = isUnavailable(market.symbol) ? str(token?.token_symbol) || "token" : market.symbol;
  const shareText = shareTokenRiskText({
    chain,
    symbol,
    grade,
    finding: `${findings[0]?.text || "No critical token-control flags found"}.`,
  });
  return {
    chain,
    address,
    grade,
    findings,
    market,
    security,
    shareText,
    shareUrl: shareTokenRiskUrl(shareText),
    scannedAt: new Date().toISOString(),
  };
}

export async function runTokenScan(chain: TokenScanChain, address: string): Promise<TokenScanResult> {
  if (chain === "solana") return scanSolana(address);
  return scanEvm(chain, address);
}
