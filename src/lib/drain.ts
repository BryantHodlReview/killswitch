export const DRAIN_DROP_RATIO = 0.35;
export const DRAIN_MIN_PRIOR_BALANCE = 0.01;

export type DrainVerdict = {
  spiked: boolean;
  dropRatio: number;
  priorBalance: number;
  currentBalance: number;
  status: "PENDING" | "STABLE" | "DRAIN_VELOCITY_SPIKE";
};

export function detectDrainVelocity(priorBalance: number | null, currentBalance: number): DrainVerdict {
  if (priorBalance == null || !Number.isFinite(priorBalance) || !Number.isFinite(currentBalance)) {
    return {
      spiked: false,
      dropRatio: 0,
      priorBalance: priorBalance ?? 0,
      currentBalance,
      status: "PENDING",
    };
  }
  if (priorBalance < DRAIN_MIN_PRIOR_BALANCE) {
    return { spiked: false, dropRatio: 0, priorBalance, currentBalance, status: "STABLE" };
  }
  const dropRatio = (priorBalance - currentBalance) / priorBalance;
  const spiked = dropRatio >= DRAIN_DROP_RATIO;
  return {
    spiked,
    dropRatio,
    priorBalance,
    currentBalance,
    status: spiked ? "DRAIN_VELOCITY_SPIKE" : "STABLE",
  };
}
