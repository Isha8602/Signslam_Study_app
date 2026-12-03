import { RECOGNITION_CONFIG } from '../config/recognition';
import type { AcceptEvidence } from '../lib/acceptTypes';
import type { DrillStatus } from '../types';
export type AcceptBlockReason = 'STALE_INDEX' | 'COOLDOWN' | 'POSE_NOT_RELEASED' | 'STATUS_LOCKED' | 'HOLD_NOT_REACHED' | 'STALE_FRAME' | 'MIN_HAND_FRAMES';
export type AcceptRuleState = { expectedTarget?: string; status: DrillStatus; lastIndexAdvanceAt: number; lastAcceptedLetter: string; poseReleased: boolean; lastAcceptedFrameAt: number };
export function getAcceptBlockReason(evidence: AcceptEvidence, state: AcceptRuleState, now = performance.now()): AcceptBlockReason | null {
  if (!state.expectedTarget || evidence.target !== state.expectedTarget || evidence.target.length !== 1) return 'STALE_INDEX';
  if (!Number.isFinite(evidence.frameAt) || evidence.frameAt <= state.lastAcceptedFrameAt || now - evidence.frameAt < 0 || now - evidence.frameAt > 150) return 'STALE_FRAME';
  if (evidence.cameraStatus !== 'live' || evidence.videoReadyState < 2 || !['waiting', 'holding'].includes(state.status)) return 'STATUS_LOCKED';
  if (!evidence.handVisible || evidence.landmarkCount !== 21 || evidence.handednessScore < .5) return 'STALE_FRAME';
  if (!evidence.motionDetected && (evidence.top3[0]?.letter.toUpperCase() !== state.expectedTarget || evidence.targetProbability < RECOGNITION_CONFIG.ACCEPT_CONFIDENCE)) return 'STALE_FRAME';
  if (evidence.consecutiveHandFrames < 5) return 'MIN_HAND_FRAMES';
  if (state.lastIndexAdvanceAt && now - state.lastIndexAdvanceAt < RECOGNITION_CONFIG.ADVANCE_COOLDOWN_MS) return 'COOLDOWN';
  if (evidence.holdMs < RECOGNITION_CONFIG.HOLD_MS) return 'HOLD_NOT_REACHED';
  if (state.lastAcceptedLetter === state.expectedTarget && !state.poseReleased) return 'POSE_NOT_RELEASED';
  return null;
}
