import * as ort from 'onnxruntime-web';
import type { Prediction } from '../types';

export const MODEL_URL = '/asl_model.onnx';
export const CLASSES_URL = '/classes.json';
export type ClassifierDebug = { sessionLoaded: boolean; modelHttpStatus: number | null; classesHttpStatus: number | null; inputName: string; inputShape: Array<number | string> | null; inputType: string; outputNames: string[]; rawOutput: unknown[]; top3: Prediction[]; error: string | null };
const debugState: ClassifierDebug = { sessionLoaded: false, modelHttpStatus: null, classesHttpStatus: null, inputName: '', inputShape: null, inputType: '', outputNames: [], rawOutput: [], top3: [], error: null };
export const getClassifierDebug = (): ClassifierDebug => ({ ...debugState, inputShape: debugState.inputShape ? [...debugState.inputShape] : null, outputNames: [...debugState.outputNames], rawOutput: [...debugState.rawOutput], top3: [...debugState.top3] });
export function clearClassifierPrediction() { debugState.rawOutput = []; debugState.top3 = []; }
type Session = Awaited<ReturnType<typeof ort.InferenceSession.create>>;
let sessionPromise: Promise<Session> | null = null;
let classesPromise: Promise<string[]> | null = null;
let loadedClasses: string[] = [];

export function getClassLabels(): string[] { return [...loadedClasses]; }

// This installed browser build loads its JSEP runtime module; pin the matching
// module and binary locally. Sessions still explicitly use the WASM provider.
// @vite-ignore
ort.env.wasm.wasmPaths = { mjs: import.meta.env.DEV ? '/src/vendor/ort-wasm-simd-threaded.jsep.mjs' : '/ort/ort-wasm-simd-threaded.jsep.mjs', wasm: '/ort/ort-wasm-simd-threaded.jsep.wasm' };
ort.env.webgpu = false;
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
if (typeof window !== 'undefined') window.__signSlamOrtWasmPaths = { wasmPaths: ort.env.wasm.wasmPaths, threads: ort.env.wasm.numThreads };

export async function loadClasses(): Promise<string[]> {
  classesPromise ??= fetch(CLASSES_URL).then(async response => {
    debugState.classesHttpStatus = response.status;
    if (!response.ok) throw new Error(`Class labels request failed (${response.status}) at ${CLASSES_URL}`);
    const labels = await response.json() as unknown;
    if (!Array.isArray(labels) || labels.length === 0 || labels.some(label => typeof label !== 'string')) throw new Error('classes.json must contain a non-empty array of string labels.');
    loadedClasses = (labels as string[]).map(label => label.toLowerCase());
    return loadedClasses;
  }).catch(error => { classesPromise = null; throw error; });
  return classesPromise;
}

async function createSession(): Promise<Session> {
  const response = await fetch(MODEL_URL);
  debugState.modelHttpStatus = response.status;
  const contentType = response.headers.get('content-type') ?? '';
  if (!response.ok || contentType.includes('text/html')) throw new Error(`ONNX model unavailable (${response.status}, ${contentType || 'unknown content type'}) at ${MODEL_URL}`);
  const bytes = await response.arrayBuffer();
  if (!bytes.byteLength) throw new Error(`ONNX model file is empty: ${MODEL_URL}`);
  console.info('[SignSlam] ONNX Runtime WASM assets', ort.env.wasm.wasmPaths, `threads=${ort.env.wasm.numThreads}`);
  const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
  debugState.inputName = session.inputNames[0] ?? '';
  const inputMetadata = session.inputMetadata[0];
  debugState.inputShape = inputMetadata?.isTensor ? [...inputMetadata.shape] : null;
  debugState.inputType = inputMetadata?.type ?? '';
  debugState.outputNames = [...session.outputNames];
  if (!debugState.inputName || session.outputNames.length < 2) throw new Error(`Expected a label output and a probability output, received ${session.outputNames.join(', ') || 'no outputs'}.`);
  const batchDimension = debugState.inputShape?.[0];
  const dynamicBatch = typeof batchDimension === 'string' || batchDimension === -1 || batchDimension === 4294967295;
  if (debugState.inputType !== 'float32' || debugState.inputShape?.length !== 2 || batchDimension !== 1 && !dynamicBatch || debugState.inputShape[1] !== 63) throw new Error(`Expected float32 model input with shape [1,63], received ${debugState.inputType} ${JSON.stringify(debugState.inputShape)}.`);
  debugState.inputShape = [1, 63];
  debugState.sessionLoaded = true; debugState.error = null;
  return session;
}

export async function loadClassifier(): Promise<void> {
  sessionPromise ??= createSession().catch(error => { debugState.sessionLoaded = false; debugState.error = error instanceof Error ? error.message : String(error); sessionPromise = null; throw error; });
  await sessionPromise;
}

/** Mirrors Dataset notebook cell 9: raw MediaPipe XYZ, wrist-relative, divided by norm(landmark 9). */
export function normalizeLandmarks(landmarks: Array<{ x: number; y: number; z: number }>): number[] {
  if (landmarks.length !== 21) throw new Error(`Expected 21 hand landmarks, got ${landmarks.length}.`);
  const points = landmarks.map(({ x, y, z }) => [x, y, z]);
  const wrist = points[0]!;
  const palmLength = Math.hypot(...points[9]!.map((value, axis) => value - wrist[axis]!));
  if (!Number.isFinite(palmLength) || palmLength === 0) throw new Error('Wrist-to-landmark-9 normalization length is zero or invalid.');
  return points.flatMap(point => point.map((value, axis) => (value - wrist[axis]!) / palmLength));
}

export async function predict(landmarks: number[], target: string): Promise<Prediction> {
  if (landmarks.length !== 63) throw new Error(`Classifier expects 63 normalized values, received ${landmarks.length}.`);
  await loadClassifier();
  const [session, classes] = await Promise.all([sessionPromise!, loadClasses()]);
  const input = new ort.Tensor('float32', Float32Array.from(landmarks), [1, 63]);
  const outputs = await session.run({ [session.inputNames[0]!]: input });
  const labelOutput = outputs[session.outputNames[0]!]; const probabilityOutput = outputs[session.outputNames[1]!];
  if (!labelOutput || !probabilityOutput) throw new Error('Model did not return both label and probability outputs.');
  const predictedLabel = String(labelOutput.data[0] ?? '').toLowerCase();
  const probabilities = Array.from(probabilityOutput.data as ArrayLike<number>, Number);
  if (!predictedLabel) throw new Error('The model label output was empty.');
  if (probabilities.length !== classes.length) throw new Error(`Model returned ${probabilities.length} probabilities for ${classes.length} class labels.`);
  const top3 = probabilities.map((confidence, index) => ({ letter: classes[index]!.toLowerCase(), confidence })).sort((a, b) => b.confidence - a.confidence).slice(0, 3);
  const predictedConfidence = probabilities[classes.indexOf(predictedLabel)] ?? top3.find(item => item.letter === predictedLabel)?.confidence ?? 0;
  debugState.rawOutput = [Array.from(labelOutput.data as ArrayLike<unknown>).slice(0, 3), probabilities]; debugState.top3 = top3; debugState.error = null;
  return { letter: predictedLabel, confidence: predictedConfidence, target_probability: probabilities[classes.indexOf(target.toLowerCase())] ?? 0, top3 };
}
