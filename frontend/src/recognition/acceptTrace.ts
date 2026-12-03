export type AcceptTraceEvent = { sequence: number; time: number; type: string; [key: string]: unknown };
let sequence = 0;
let events: AcceptTraceEvent[] = [];
const listeners = new Set<() => void>();
export function recordAcceptEvent(type: string, detail: Record<string, unknown> = {}) {
  const event: AcceptTraceEvent = { sequence: ++sequence, time: Math.round(performance.now()), type, ...detail };
  events = [...events, event].slice(-10);
  console.info(`[SignSlam] ${type}`, event);
  listeners.forEach(listener => listener());
}
export function getAcceptEvents() { return events; }
export function subscribeAcceptEvents(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
