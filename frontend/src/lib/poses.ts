export type Landmark3 = [number, number, number];
export type PoseMap = Record<string, Landmark3[]>;

let poses: PoseMap = {};
let available = false;
export async function loadPoses(): Promise<boolean> {
  try {
    const response = await fetch('/templates.json');
    if (!response.ok) return false;
    const data = await response.json() as PoseMap;
    poses = data;
    available = true;
  } catch { available = false; }
  return available;
}

export function getPose(letter: string): Landmark3[] | undefined { return poses[letter.toLowerCase()]; }
export function hasPoseTemplates(): boolean { return available; }

export function comparePose(actual: number[], target: Landmark3[] | undefined): boolean[] {
  if (!target || actual.length !== 63) return Array.from({ length: 21 }, () => false);
  return target.map((point, index) => {
    const base = index * 3;
    const dx = actual[base]! - point[0];
    const dy = actual[base + 1]! - point[1];
    const dz = actual[base + 2]! - point[2];
    return Math.hypot(dx, dy, dz) < 0.3;
  });
}
