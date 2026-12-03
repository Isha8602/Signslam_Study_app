export const RECOGNITION_CONFIG = {
  ACCEPT_CONFIDENCE: 0.35,
  HOLD_MS: 0,
  CONFIRM_MS: 0,
  ADVANCE_COOLDOWN_MS: 300,
  BELOW_THRESHOLD_RESET_MS: 300,
  RELEASE_MS: 300,
  PROBABILITY_WINDOW: 5,
  LOW_CONFIDENCE_HINT_MS: 6000,
  MOTION_HISTORY_MS: 1500,
  MOTION_J_HOOK_LENGTH: 0.2,
  MOTION_DIRECTION_TOLERANCE: 0.42,
  MOTION_MIN_SEGMENT_LENGTH: 0.12,
} as const;

export function matchTarget(target: string, probabilities: Array<{ letter: string; confidence: number }>) {
  const sorted = [...probabilities].sort((a, b) => b.confidence - a.confidence);
  const top3 = sorted.slice(0, 3);
  const p = probabilities.find(item => item.letter.toLowerCase() === target.toLowerCase())?.confidence ?? 0;
  const top1 = sorted[0] ?? null;
  const isMatch = p >= RECOGNITION_CONFIG.ACCEPT_CONFIDENCE && top1?.letter.toLowerCase() === target.toLowerCase();
  return { p, top1, top3, isMatch, matchScore: p, rule: isMatch ? 'threshold-and-top1' as const : null };
}
