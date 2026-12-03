import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { loadClassifier, loadClasses } from '../lib/classifier';

export const HAND_MODEL_URL = '/models/hand_landmarker.task';
export const MEDIAPIPE_WASM_URL = '/mediapipe/';
export type EngineStage = 'getUserMedia' | 'firstFrame' | 'wasm' | 'handModel' | 'landmarker' | 'onnx' | 'classes' | 'warmup' | 'firstDetection';
export type StageTiming = { stage: EngineStage; ms: number; durationMs: number; completedAt: number; completed: boolean; error?: string };
export type RecognitionEngine = {
  getHandLandmarker: () => Promise<HandLandmarker>;
  attachCamera: (video: HTMLVideoElement) => Promise<MediaStream>;
  detachCamera: (video: HTMLVideoElement) => void;
  stopCamera: () => void;
  getTimings: () => StageTiming[];
  getReady: () => boolean;
  markFirstDetection: () => void;
  getLoadingStage: () => string;
  getSlowestLoadingStage: () => { name: string; elapsedMs: number } | null;
  getDelegate: () => 'GPU' | 'CPU' | 'none';
};

const timings = new Map<EngineStage, StageTiming>();
const subscribers = new Set<() => void>();
const attachedVideos = new Set<HTMLVideoElement>();
const pendingStages = new Set<string>();
const pendingStageStarts = new Map<string, number>();
let activeStage = 'Waiting';
let delegate: 'GPU' | 'CPU' | 'none' = 'none';
let firstDetectionStartedAt = 0;
let enginePromise: Promise<void> | null = null;
let landmarker: HandLandmarker | null = null;
let stream: MediaStream | null = null;
let openingCamera: Promise<MediaStream> | null = null;
let idleStopTimer: number | null = null;

function complete(stage: EngineStage, start: number, error?: unknown) {
  const durationMs = performance.now() - start;
  const item: StageTiming = { stage, ms: Math.round(durationMs), durationMs, completedAt: performance.now(), completed: !error, ...(error ? { error: error instanceof Error ? error.message : String(error) } : {}) };
  timings.set(stage, item);
  console.info(`[SignSlam] timing stage=${stage} ms=${item.ms}${error ? ` error=${item.error}` : ''}`);
  subscribers.forEach(listener => listener());
}

function stage<T>(name: EngineStage, task: () => Promise<T>): Promise<T> {
  const start = performance.now();
  pendingStages.add(name); pendingStageStarts.set(name, start); activeStage = stageLabel(name); subscribers.forEach(listener => listener());
  return task().then(value => { complete(name, start); pendingStages.delete(name); pendingStageStarts.delete(name); activeStage = pendingStages.size ? stageLabel([...pendingStages][pendingStages.size - 1] as EngineStage) : 'Preparing recognizer'; subscribers.forEach(listener => listener()); return value; }, error => { complete(name, start, error); pendingStages.delete(name); pendingStageStarts.delete(name); activeStage = pendingStages.size ? stageLabel([...pendingStages][pendingStages.size - 1] as EngineStage) : 'Recognizer setup failed'; subscribers.forEach(listener => listener()); throw error; });
}

function stageLabel(stage: EngineStage) { return ({ wasm: 'Loading hand model runtime...', handModel: 'Loading hand model...', onnx: 'Loading letter model...', classes: 'Loading letter labels...', landmarker: 'Preparing hand recognizer...', warmup: 'Warming up recognizer...', getUserMedia: 'Starting camera...', firstFrame: 'Waiting for camera frame...', firstDetection: 'Detecting first frame...' } as Record<EngineStage, string>)[stage]; }

async function initialize() {
  const wasmPromise = stage('wasm', () => FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL));
  const taskPromise = stage('handModel', async () => {
    const response = await fetch(HAND_MODEL_URL);
    const contentType = response.headers.get('content-type') ?? '';
    window.__signSlamHandModelStatus = response.status;
    if (!response.ok || contentType.includes('text/html')) throw new Error(`Hand model unavailable (${response.status}) at ${HAND_MODEL_URL}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length) throw new Error('Hand landmarker task file is empty.');
    return bytes;
  });
  const onnxPromise = stage('onnx', () => loadClassifier());
  const classesPromise = stage('classes', () => loadClasses());
  const [vision, modelBytes] = await Promise.all([wasmPromise, taskPromise, onnxPromise, classesPromise]).then(values => [values[0], values[1]] as const);
  const start = performance.now();
  pendingStages.add('landmarker'); pendingStageStarts.set('landmarker', start); activeStage = stageLabel('landmarker'); subscribers.forEach(listener => listener());
  const preferred = localStorage.getItem('signslam-mediapipe-delegate');
  const candidates: Array<'GPU' | 'CPU'> = preferred === 'CPU' ? ['CPU'] : ['GPU', 'CPU'];
  for (const delegate of candidates) {
    try {
      if (delegate === 'GPU') {
        let abandoned = false;
        const create = HandLandmarker.createFromOptions(vision, { baseOptions: { modelAssetBuffer: modelBytes, delegate }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .3, minHandPresenceConfidence: .3, minTrackingConfidence: .3 });
        const timeout = new Promise<never>((_, reject) => window.setTimeout(() => { abandoned = true; reject(new Error('GPU delegate exceeded 3000 ms')); }, 3000));
        try { const candidate = await Promise.race([create, timeout]); if (abandoned) candidate.close(); else landmarker = candidate; }
        catch (error) { void create.then(candidate => candidate.close()).catch(() => undefined); throw error; }
      } else {
        landmarker = await HandLandmarker.createFromOptions(vision, { baseOptions: { modelAssetBuffer: modelBytes, delegate }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .3, minHandPresenceConfidence: .3, minTrackingConfidence: .3 });
      }
      localStorage.setItem('signslam-mediapipe-delegate', delegate);
      engineDelegate(delegate);
      complete('landmarker', start);
      pendingStages.delete('landmarker'); pendingStageStarts.delete('landmarker'); activeStage = 'Warming up recognizer...';
      console.info(`[SignSlam] HandLandmarker ready delegate=${delegate}`);
      break;
    } catch (error) {
      if (delegate === 'CPU') { complete('landmarker', start, error); pendingStages.delete('landmarker'); pendingStageStarts.delete('landmarker'); throw error; }
      console.warn('[SignSlam] GPU creation failed or exceeded 3000 ms; falling back to CPU.', error);
    }
  }
  if (!landmarker) throw new Error('HandLandmarker could not be created.');
  const blank = document.createElement('canvas'); blank.width = 64; blank.height = 64;
  const warmupStart = performance.now();
  landmarker.detectForVideo(blank, performance.now());
  complete('warmup', warmupStart);
  activeStage = 'Ready'; subscribers.forEach(listener => listener());
}

function ensureEngine() {
  enginePromise ??= initialize().catch(error => { enginePromise = null; throw error; });
  return enginePromise;
}

const engine: RecognitionEngine = {
  async getHandLandmarker() { await ensureEngine(); return landmarker!; },
  async attachCamera(video) {
    const modelsReady = ensureEngine();
    if (idleStopTimer !== null) { window.clearTimeout(idleStopTimer); idleStopTimer = null; }
    const start = performance.now();
    let reusedStream = false;
    if (!stream || !stream.getVideoTracks().some(track => track.readyState === 'live')) {
      activeStage = 'Starting camera...'; pendingStages.add('getUserMedia'); pendingStageStarts.set('getUserMedia', start); subscribers.forEach(listener => listener());
      openingCamera ??= navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' }, audio: false });
      try { stream = await openingCamera; complete('getUserMedia', start); }
      catch (error) { complete('getUserMedia', start, error); throw error; }
      finally { openingCamera = null; pendingStages.delete('getUserMedia'); pendingStageStarts.delete('getUserMedia'); }
    } else { reusedStream = true; console.info(`[SignSlam] timing stage=getUserMedia ms=0 reused=true`); }
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    const firstFrameStart = performance.now();
    pendingStages.add('firstFrame'); pendingStageStarts.set('firstFrame', firstFrameStart); activeStage = stageLabel('firstFrame'); subscribers.forEach(listener => listener());
    try {
      await video.play();
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('Timed out waiting for the first camera frame.')), 10000);
        video.addEventListener('loadeddata', () => { window.clearTimeout(timeout); resolve(); }, { once: true });
        video.addEventListener('error', () => { window.clearTimeout(timeout); reject(new Error('The browser could not read the camera stream.')); }, { once: true });
      });
    } catch (error) { if (!timings.has('firstFrame')) complete('firstFrame', firstFrameStart, error); pendingStages.delete('firstFrame'); pendingStageStarts.delete('firstFrame'); throw error; }
    if (!timings.has('firstFrame')) { complete('firstFrame', firstFrameStart); firstDetectionStartedAt = performance.now(); }
    else console.info(`[SignSlam] timing stage=firstFrame ms=${Math.round(performance.now() - firstFrameStart)} reused=${reusedStream}`);
    pendingStages.delete('firstFrame'); pendingStageStarts.delete('firstFrame');
    attachedVideos.add(video);
    await modelsReady;
    return stream;
  },
  detachCamera(video) {
    attachedVideos.delete(video);
    if (video.srcObject === stream) { video.pause(); video.srcObject = null; }
    if (attachedVideos.size) return;
    if (idleStopTimer !== null) window.clearTimeout(idleStopTimer);
    idleStopTimer = window.setTimeout(() => { if (stream) stream.getTracks().forEach(track => track.stop()); stream = null; idleStopTimer = null; }, 60_000);
  },
  stopCamera() {
    if (idleStopTimer !== null) window.clearTimeout(idleStopTimer);
    idleStopTimer = null;
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    attachedVideos.clear();
  },
  getTimings: () => [...timings.values()],
  getReady: () => !!landmarker,
  markFirstDetection() { if (!timings.has('firstDetection')) { complete('firstDetection', firstDetectionStartedAt || performance.now()); activeStage = 'Ready'; } },
  getLoadingStage: () => activeStage,
  getSlowestLoadingStage() {
    const now = performance.now();
    const latest = [...pendingStageStarts.entries()].sort((a, b) => (now - b[1]) - (now - a[1]))[0];
    return latest ? { name: stageLabel(latest[0] as EngineStage), elapsedMs: now - latest[1] } : null;
  },
  getDelegate: () => delegate,
};

function engineDelegate(value: 'GPU' | 'CPU') { delegate = value; }

export function getEngine(): RecognitionEngine { return engine; }
export function preloadEngine() { void ensureEngine().catch(error => console.error('[SignSlam] Background recognizer preload failed', error)); }
export function subscribeEngine(listener: () => void) { subscribers.add(listener); return () => subscribers.delete(listener); }
