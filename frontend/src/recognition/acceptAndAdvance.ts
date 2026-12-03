import { useDailyStore } from '../lib/dailyStore';
import { useLearningStore } from '../lib/learningStore';
import type { AcceptContext, AcceptEvidence } from '../lib/acceptTypes';
import { recordAcceptEvent } from './acceptTrace';

/** The shared recognition path routes an accepted frame to the active screen's isolated store. */
export function acceptAndAdvance(
  context: AcceptContext,
  evidence: AcceptEvidence,
  onAccepted?: () => void,
): boolean {
  const store = context === 'daily-word' ? useDailyStore.getState() : useLearningStore.getState();
  const from = context === 'daily-word' ? (store as ReturnType<typeof useDailyStore.getState>).letterIndex : context === 'learning-word' ? (store as ReturnType<typeof useLearningStore.getState>).currentWordIndex : (store as ReturnType<typeof useLearningStore.getState>).currentLetterIndex;
  const accepted = store.acceptLetter(evidence, onAccepted);
  if (accepted) {
    const latest = context === 'daily-word' ? useDailyStore.getState() : useLearningStore.getState();
    const to = context === 'daily-word' ? (latest as ReturnType<typeof useDailyStore.getState>).letterIndex : context === 'learning-word' ? (latest as ReturnType<typeof useLearningStore.getState>).currentWordIndex : (latest as ReturnType<typeof useLearningStore.getState>).currentLetterIndex;
    recordAcceptEvent('ADVANCED', { from, to, target: evidence.target, holdMs: evidence.holdMs, frameId: evidence.frameId });
  }
  return accepted;
}
