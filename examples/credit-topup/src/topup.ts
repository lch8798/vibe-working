// policy: POL-CREDIT-001
export const TOPUP_STEP = 10;
export const TOPUP_MIN = 10;
export const TOPUP_MAX = 1_000;

export function topupProblem(credits: number): 'step' | 'min' | 'max' | null {
  if (!Number.isInteger(credits) || credits % TOPUP_STEP !== 0) return 'step';
  if (credits < TOPUP_MIN) return 'min';
  if (credits > TOPUP_MAX) return 'max';
  return null;
}
