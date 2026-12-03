import { RECOGNITION_CONFIG } from '../config/recognition';

export type MotionPoint = { x: number; y: number; z?: number };
export type MotionFrame = { at: number; landmarks: MotionPoint[] };

/** Landmark-history detector for ASL's two motion letters. Coordinates are normalized by hand size. */
export class MotionDetector {
  private history: MotionFrame[] = [];

  reset() { this.history = []; }

  add(landmarks: MotionPoint[], at = performance.now()) {
    this.history.push({ at, landmarks });
    this.history = this.history.filter(frame => at - frame.at <= RECOGNITION_CONFIG.MOTION_HISTORY_MS);
  }

  getTrail(letter: string): MotionPoint[] {
    const tip = letter.toUpperCase() === 'J' ? 20 : 8;
    return this.history.flatMap(frame => frame.landmarks[tip] ? [frame.landmarks[tip]!] : []);
  }

  detect(letter: string): boolean {
    const target = letter.toUpperCase();
    if (target !== 'J' && target !== 'Z' || this.history.length < 5) return false;
    const frames = this.history;
    const first = frames[0]!.landmarks;
    const wrist = first[0]; const middle = first[9];
    if (!wrist || !middle) return false;
    if (target === 'Z' && !fingerExtended(first, 8, 6, 5)) return false;
    const scale = Math.hypot(middle.x - wrist.x, middle.y - wrist.y);
    if (!scale) return false;
    const tip = target === 'J' ? 20 : 8;
    const points = frames.flatMap(frame => frame.landmarks[tip] ? [frame.landmarks[tip]!] : []);
    if (points.length < 5) return false;
    const origin = points[0]!; const normalized = points.map(point => ({ x: (point.x - origin.x) / scale, y: (point.y - origin.y) / scale }));
    if (target === 'J') {
      // A down stroke followed by a leftward hook (mirrored video means signer-left is positive x).
      let lowest = 0;
      normalized.forEach((point, index) => { if (point.y > normalized[lowest]!.y) lowest = index; });
      const start = normalized[0]!; const bend = normalized[lowest]!; const end = normalized[normalized.length - 1]!;
      const down = bend.y - start.y;
      const hook = end.x - bend.x;
      // J can be drawn in either horizontal direction depending on hand orientation
      // and mirrored camera coordinates; accept a clear hook on either side.
      return lowest > 0 && lowest < normalized.length - 1 && down >= RECOGNITION_CONFIG.MOTION_J_HOOK_LENGTH && Math.abs(hook) >= RECOGNITION_CONFIG.MOTION_J_HOOK_LENGTH;
    }
    // Find three sustained strokes in the characteristic right, down-left, right pattern.
    const segments = simplifyDirections(normalized, RECOGNITION_CONFIG.MOTION_MIN_SEGMENT_LENGTH);
    for (let i = 0; i + 2 < segments.length; i++) {
      const [a, b, c] = segments.slice(i, i + 3);
      if (a!.x > 0 && Math.abs(a!.y) < RECOGNITION_CONFIG.MOTION_DIRECTION_TOLERANCE &&
          b!.x < 0 && b!.y > 0 && Math.abs(Math.abs(b!.x) - Math.abs(b!.y)) < RECOGNITION_CONFIG.MOTION_DIRECTION_TOLERANCE &&
          c!.x > 0 && Math.abs(c!.y) < RECOGNITION_CONFIG.MOTION_DIRECTION_TOLERANCE) return true;
    }
    return false;
  }
}

function fingerExtended(points: MotionPoint[], tip: number, pip: number, mcp: number) {
  const a = points[tip]; const b = points[pip]; const c = points[mcp];
  if (!a || !b || !c) return false;
  const distal = Math.hypot(a.x - b.x, a.y - b.y);
  const proximal = Math.hypot(b.x - c.x, b.y - c.y);
  const reach = Math.hypot(a.x - c.x, a.y - c.y);
  return reach > proximal * 1.25 && distal > proximal * 0.45;
}

function simplifyDirections(points: MotionPoint[], minLength: number) {
  const vectors: { x: number; y: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i]!.x - points[i - 1]!.x; const dy = points[i]!.y - points[i - 1]!.y;
    if (Math.hypot(dx, dy) >= minLength) vectors.push({ x: dx, y: dy });
  }
  // Merge adjacent samples moving in the same broad direction.
  const merged: { x: number; y: number }[] = [];
  for (const vector of vectors) {
    const previous = merged[merged.length - 1];
    if (previous && Math.sign(previous.x) === Math.sign(vector.x) && Math.sign(previous.y) === Math.sign(vector.y)) {
      previous.x += vector.x; previous.y += vector.y;
    } else merged.push({ ...vector });
  }
  return merged;
}
