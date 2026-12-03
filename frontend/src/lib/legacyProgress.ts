export function readLegacyProgress(): Record<string, unknown> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const payload = JSON.parse(localStorage.getItem('signslam-progress-v1') ?? 'null') as { state?: Record<string, unknown> } | null;
    return payload?.state ?? {};
  } catch { return {}; }
}
