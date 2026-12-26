export type PlanId = "free" | "pro" | "max";

export const PLAN_DAYS = 30;
export const PLAN_PERIOD_S = PLAN_DAYS * 24 * 60 * 60;

export const FREE_BOT_LIMIT = 1;
export const FREE_WALLET_LIMIT = 1;
export const PRO_BOT_LIMIT = 5;
export const PRO_WALLET_LIMIT = 5;
/** Safety ceiling for Max so a single account cannot grow without bound. UI still says unlimited. */
export const MAX_BOT_LIMIT = 100;
export const MAX_WALLET_LIMIT = 50;

export const FREE_ALERT_COOLDOWN_S = 900;
export const PRO_ALERT_COOLDOWN_S = 900;
export const MAX_ALERT_COOLDOWN_S = 60;

export type PlanLimits = {
  id: PlanId;
  label: string;
  bots: number;
  wallets: number;
  unlimitedBots: boolean;
  unlimitedWallets: boolean;
  signedKillSwitch: boolean;
  priorityAlerts: boolean;
  alertCooldownS: number;
  expiresAt: number | null;
};

export const PLAN_CATALOG: Record<
  PlanId,
  {
    id: PlanId;
    name: string;
    price: string;
    bots: number;
    wallets: number;
    unlimitedBots: boolean;
    unlimitedWallets: boolean;
    signedKillSwitch: boolean;
    priorityAlerts: boolean;
    features: string[];
  }
> = {
  free: {
    id: "free",
    name: "30-Day Free Trial",
    price: "$0 for 30 days",
    bots: FREE_BOT_LIMIT,
    wallets: FREE_WALLET_LIMIT,
    unlimitedBots: false,
    unlimitedWallets: false,
    signedKillSwitch: false,
    priorityAlerts: false,
    features: [
      "1 bot + 1 immutable wallet",
      "30-day free trial",
      "Heartbeat, spam, and rule alerts",
      "Then Pro or Max to keep monitoring active",
    ],
  },
  pro: {
    id: "pro",
    name: "Pro",
    price: "$9.99/mo",
    bots: PRO_BOT_LIMIT,
    wallets: PRO_WALLET_LIMIT,
    unlimitedBots: false,
    unlimitedWallets: false,
    signedKillSwitch: true,
    priorityAlerts: false,
    features: [
      "Up to 5 monitored bots",
      "Up to 5 read-only wallet watchers",
      "Signed kill-switch webhooks",
      "Pay >= 9.99 USDC, >= 0.065 SOL, or >= $9.99 of ZEC",
    ],
  },
  max: {
    id: "max",
    name: "Max",
    price: "$19.99/mo",
    bots: MAX_BOT_LIMIT,
    wallets: MAX_WALLET_LIMIT,
    unlimitedBots: true,
    unlimitedWallets: true,
    signedKillSwitch: true,
    priorityAlerts: true,
    features: [
      "Unlimited monitored bots",
      "Unlimited wallet watchers",
      "Signed kill-switch webhooks",
      "Priority webhook alerts",
      "Pay >= 19.99 USDC, >= 0.13 SOL, or >= $19.99 of ZEC",
    ],
  },
};

export function planRank(plan: PlanId): number {
  switch (plan) {
    case "free":
      return 0;
    case "pro":
      return 1;
    case "max":
      return 2;
    default: {
      const exhaustive: never = plan;
      return exhaustive;
    }
  }
}

export function isPlanId(value: string): value is PlanId {
  return value === "free" || value === "pro" || value === "max";
}

export function limitsFor(plan: PlanId, expiresAt: number | null = null): PlanLimits {
  const catalog = PLAN_CATALOG[plan];
  return {
    id: plan,
    label: catalog.name,
    bots: catalog.bots,
    wallets: catalog.wallets,
    unlimitedBots: catalog.unlimitedBots,
    unlimitedWallets: catalog.unlimitedWallets,
    signedKillSwitch: catalog.signedKillSwitch,
    priorityAlerts: catalog.priorityAlerts,
    alertCooldownS:
      plan === "max" ? MAX_ALERT_COOLDOWN_S : plan === "pro" ? PRO_ALERT_COOLDOWN_S : FREE_ALERT_COOLDOWN_S,
    expiresAt,
  };
}

export function upgradeMessage(kind: "bot" | "wallet" | "kill-switch", plan: PlanId): string {
  if (kind === "kill-switch") {
    return "Signed kill-switch webhooks are included with Pro and Max. Upgrade to send HMAC-signed kill-switch signals.";
  }
  if (plan === "free") {
    return kind === "bot"
      ? "The 30-day free trial monitors 1 bot. Upgrade to Pro for up to 5 bots, or Max for unlimited bots."
      : "The 30-day free trial watches 1 wallet. Upgrade to Pro for up to 5 wallets, or Max for unlimited wallets.";
  }
  if (plan === "pro") {
    return kind === "bot"
      ? "Pro tier monitors up to 5 bots. Upgrade to Max for unlimited bots."
      : "Pro tier watches up to 5 wallets. Upgrade to Max for unlimited wallets.";
  }
  return kind === "bot"
    ? `This account has reached the ${MAX_BOT_LIMIT}-bot safety cap.`
    : `This account has reached the ${MAX_WALLET_LIMIT}-wallet safety cap.`;
}
