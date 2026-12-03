import type { AcceptEvidence } from './acceptTypes';
export type { AcceptEvidence } from './acceptTypes';
type AdvanceAudit = Pick<AcceptEvidence, 'handVisible' | 'targetProbability' | 'top3' | 'frameId' | 'frameAt' | 'target'> & { holdMs: number };
let latestAudit: AdvanceAudit = { handVisible: false, targetProbability: 0, top3: [], frameId: 0, frameAt: 0, target: '', holdMs: 0 };
export function recordRecognitionAudit(audit: AdvanceAudit) { latestAudit = audit; }
export function getRecognitionAudit(): AdvanceAudit { const age = performance.now() - latestAudit.frameAt; return age >= 0 && age <= 150 ? latestAudit : { ...latestAudit, handVisible: false, targetProbability: 0, top3: [], holdMs: 0 }; }
