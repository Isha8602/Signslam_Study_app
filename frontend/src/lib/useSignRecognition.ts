import { useCallback, useEffect, useRef, useState } from 'react';
import { HandLandmarker } from '@mediapipe/tasks-vision';
import { clearClassifierPrediction, getClassLabels, getClassifierDebug, normalizeLandmarks, predict, type ClassifierDebug } from './classifier';
import type { Prediction } from '../types';
import { matchTarget, RECOGNITION_CONFIG } from '../config/recognition';
import { MotionDetector } from './motionDetector';
import type { MotionPoint } from './motionDetector';
import { getEngine, HAND_MODEL_URL } from '../recognition/engine';
import { acceptAndAdvance } from '../recognition/acceptAndAdvance';
import type { AcceptContext, AcceptEvidence } from './acceptTypes';
import { recordAcceptEvent } from '../recognition/acceptTrace';

type Point = { x: number; y: number; z: number };
export type RecognitionDebug = { initialized: boolean; modelUrl: string; modelHttpStatus: number | null; delegate: 'GPU' | 'CPU' | 'none'; handsDetected: number; handedness: string; rawLandmarks: Point[]; normalizedLandmarks: number[]; classifier: ClassifierDebug; lastError: string | null; sampleResult: string };
export type AcceptanceDebug = { target: string; p: number; top1: Prediction | null; top3: Prediction[]; matchScore: number; isMatch: boolean; rule: 'threshold-and-top1' | null; holdMs: number; holdTargetMs: number };
export type RecognitionState = { frameId: number; frameAt: number; target: string; handednessScore: number; letter: string | null; confidence: number; targetProbability: number; matchScore: number; isMatch: boolean; matched: boolean; matchRule: AcceptanceDebug['rule']; top3: Prediction[]; handVisible: boolean; landmarks: Point[] | null; motionTrail: MotionPoint[]; holdMs: number; consecutiveHandFrames: number; ready: boolean; error: string | null; debug: RecognitionDebug; resetForAdvance: () => void; testSampleImage: () => Promise<void> };

export type RecognitionOptions = { target: string; context: AcceptContext; cameraStatus: string; videoReadyState: number; status: string; onAccepted?: (target: string) => void };

const initialDebug = (): RecognitionDebug => ({ initialized: false, modelUrl: HAND_MODEL_URL, modelHttpStatus: null, delegate: 'none', handsDetected: 0, handedness: 'none', rawLandmarks: [], normalizedLandmarks: [], classifier: getClassifierDebug(), lastError: null, sampleResult: 'Not run' });
export function useSignRecognition(video: HTMLVideoElement | null, enabled: boolean, targetOption: string | RecognitionOptions | { target: string }, resetKey?: string | number): RecognitionState {
  const options: RecognitionOptions = typeof targetOption === 'string' ? { target: targetOption, context: 'lesson', cameraStatus: 'idle', videoReadyState: 0, status: 'idle' } : ('context' in targetOption ? targetOption : { target: targetOption.target, context: 'lesson', cameraStatus: 'idle', videoReadyState: 0, status: 'idle' });
  const target = options.target;
  const motionRef = useRef(new MotionDetector());
  const landmarkerRef = useRef<HandLandmarker | null>(null); const frameRef = useRef<number | null>(null); const lastDetectRef = useRef(-1); const lastInferenceAtRef = useRef(0); const timestampRef = useRef(0); const busyRef = useRef(false); const votesRef = useRef<Prediction[]>([]); const debugLogAtRef = useRef(0); const debugRef = useRef<RecognitionDebug>(initialDebug());
  const paddedFrameRef = useRef<HTMLCanvasElement | null>(null);
  const probabilityVotesRef = useRef<number[][]>([]);
  const holdMsRef = useRef(0); const lastMatchAtRef = useRef(0); const handFramesRef = useRef(0);
  const optionsRef = useRef(options); optionsRef.current = options;
  const onAcceptedRef = useRef(options.onAccepted); onAcceptedRef.current = options.onAccepted;
  const targetRef = useRef(target); targetRef.current = target;
  const targetGenerationRef = useRef(0);
  const resetForAdvance = useCallback(() => {
    targetGenerationRef.current++;
    motionRef.current.reset();
    clearClassifierPrediction();
    votesRef.current = [];
    probabilityVotesRef.current = [];
    holdMsRef.current = 0; lastMatchAtRef.current = 0; handFramesRef.current = 0;
    setState(value => ({ ...value, frameId: value.frameId + 1, frameAt: 0, target: targetRef.current, handednessScore: 0, letter: null, confidence: 0, targetProbability: 0, matchScore: 0, isMatch: false, matched: false, matchRule: null, top3: [], handVisible: false, landmarks: null, motionTrail: [], holdMs: 0, consecutiveHandFrames: 0 }));
  }, []);
  useEffect(() => {
    targetGenerationRef.current++;
    motionRef.current.reset();
    clearClassifierPrediction();
    votesRef.current = [];
    probabilityVotesRef.current = [];
    holdMsRef.current = 0; lastMatchAtRef.current = 0; handFramesRef.current = 0;
    setState(value => ({ ...value, frameId: value.frameId + 1, frameAt: 0, target: targetRef.current, handednessScore: 0, letter: null, confidence: 0, targetProbability: 0, matchScore: 0, isMatch: false, matched: false, matchRule: null, top3: [], handVisible: false, landmarks: null, motionTrail: [], holdMs: 0, consecutiveHandFrames: 0 }));
  }, [target, resetKey]);
  const [state, setState] = useState<Omit<RecognitionState, 'testSampleImage' | 'resetForAdvance'>>({ frameId: 0, frameAt: 0, target, handednessScore: 0, letter: null, confidence: 0, targetProbability: 0, matchScore: 0, isMatch: false, matched: false, matchRule: null, top3: [], handVisible: false, landmarks: null, motionTrail: [], holdMs: 0, consecutiveHandFrames: 0, ready: false, error: null, debug: initialDebug() });
  debugRef.current = state.debug;
  const reportError = useCallback((message: string) => {
    setState(value => ({ ...value, error: message, debug: { ...value.debug, lastError: message, classifier: getClassifierDebug() } }));
    console.error(`[SignSlam] ${message}`);
  }, []);

  useEffect(() => {
    let active = true;
    void getEngine().getHandLandmarker().then(landmarker => {
      if (!active) return;
      landmarkerRef.current = landmarker;
      setState(value => ({ ...value, ready: true, error: null, debug: { ...value.debug, initialized: true, modelHttpStatus: window.__signSlamHandModelStatus ?? null, delegate: getEngine().getDelegate(), lastError: null } }));
    }).catch(error => { if (active) reportError(error instanceof Error ? error.message : String(error)); });
    return () => { active = false; if (frameRef.current !== null) cancelAnimationFrame(frameRef.current); landmarkerRef.current = null; };
  }, [reportError]);

  useEffect(() => {
    if (!enabled || !video || !state.ready) return;
    let active = true;
    const loop = () => {
      if (!active) return;
      frameRef.current = requestAnimationFrame(loop);
      const frameNow = performance.now();
      if (busyRef.current || frameNow - lastInferenceAtRef.current < 1000 / 30 || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.currentTime === lastDetectRef.current) return;
      lastInferenceAtRef.current = frameNow;
      lastDetectRef.current = video.currentTime;
      const width = video.videoWidth; const height = video.videoHeight; if (!width || !height) return;
      try {
        // Training images are padded by 100 px on all sides before MediaPipe.
        // Apply that same square crop + padding to webcam frames; only detector
        // coordinates are transformed back for the video overlay. Classification
        // always uses the raw, unmirrored landmark x coordinates.
        const side = Math.min(width, height); const sourceX = (width - side) / 2; const sourceY = (height - side) / 2;
        const padded = paddedFrameRef.current ?? (paddedFrameRef.current = document.createElement('canvas'));
        const paddedSize = side + 200;
        if (padded.width !== paddedSize || padded.height !== paddedSize) { padded.width = paddedSize; padded.height = paddedSize; }
        const paddedContext = padded.getContext('2d'); if (!paddedContext) throw new Error('Could not prepare the padded camera frame.');
        paddedContext.fillStyle = '#000'; paddedContext.fillRect(0, 0, paddedSize, paddedSize);
        paddedContext.drawImage(video, sourceX, sourceY, side, side, 100, 100, side, side);
        const timestamp = Math.max(performance.now(), timestampRef.current + .001); timestampRef.current = timestamp;
        const result = landmarkerRef.current?.detectForVideo(padded, timestamp); if (!result) throw new Error('HandLandmarker returned no result.');
        getEngine().markFirstDetection();
        const handsDetected = result.landmarks.length; const raw = result.landmarks[0] as Point[] | undefined; const handedness = result.handednesses[0]?.[0]?.categoryName ?? 'unknown'; const handednessScore = result.handednesses[0]?.[0]?.score ?? 0; const frameAt = performance.now();
        if (!raw || raw.length !== 21 || handednessScore < .5) {
          motionRef.current.reset(); clearClassifierPrediction(); votesRef.current = []; probabilityVotesRef.current = []; busyRef.current = false; holdMsRef.current = 0; lastMatchAtRef.current = 0; handFramesRef.current = 0;
          setState(value => ({ ...value, frameId: value.frameId + 1, frameAt, target: targetRef.current, handednessScore, letter: null, confidence: 0, targetProbability: 0, matchScore: 0, isMatch: false, matched: false, matchRule: null, top3: [], landmarks: null, motionTrail: [], handVisible: false, holdMs: 0, consecutiveHandFrames: 0, error: value.error, debug: { ...value.debug, handsDetected: 0, handedness: 'none', rawLandmarks: [], normalizedLandmarks: [], classifier: getClassifierDebug() } }));
          return;
        }
        const normalized = normalizeLandmarks(raw);
        const overlayLandmarks = raw.map(point => ({ ...point, x: (point.x * paddedSize - 100 + sourceX) / width, y: (point.y * paddedSize - 100 + sourceY) / height }));
        motionRef.current.add(overlayLandmarks); handFramesRef.current++;
        setState(value => ({ ...value, frameAt, target: targetRef.current, handednessScore, landmarks: overlayLandmarks, handVisible: true, holdMs: holdMsRef.current, consecutiveHandFrames: handFramesRef.current, error: null, debug: { ...value.debug, handsDetected, handedness, rawLandmarks: raw.slice(0, 3), normalizedLandmarks: normalized.slice(0, 9), classifier: getClassifierDebug() } }));
        if (getClassifierDebug().error) return;
        busyRef.current = true;
        const generation = targetGenerationRef.current;
        void predict(normalized, 'a').then((prediction: Prediction) => {
          if (!active) return;
          if (generation !== targetGenerationRef.current) { clearClassifierPrediction(); return; }
          votesRef.current = [...votesRef.current, prediction].slice(-5);
          const counts = new Map<string, number>(); for (const vote of votesRef.current) counts.set(vote.letter.toLowerCase(), (counts.get(vote.letter.toLowerCase()) ?? 0) + 1);
          const smoothedLetter = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? prediction.letter.toLowerCase();
          const matching = votesRef.current.filter(vote => vote.letter.toLowerCase() === smoothedLetter); const confidence = matching.reduce((sum, vote) => sum + vote.confidence, 0) / Math.max(1, matching.length);
          const rawProbabilityOutput = getClassifierDebug().rawOutput[1];
          const rawVector = Array.isArray(rawProbabilityOutput) ? rawProbabilityOutput.map(Number) : [];
          probabilityVotesRef.current = [...probabilityVotesRef.current, rawVector].slice(-RECOGNITION_CONFIG.PROBABILITY_WINDOW);
          const labels = getClassLabels();
          const averaged = rawVector.map((_, index) => probabilityVotesRef.current.reduce((sum, vector) => sum + (vector[index] ?? 0), 0) / Math.max(1, probabilityVotesRef.current.length));
          const smoothedTop3 = averaged.map((probability, index) => ({ letter: labels[index] ?? '', confidence: probability })).filter(item => item.letter).sort((a, b) => b.confidence - a.confidence).slice(0, 3);
          const match = matchTarget(targetRef.current, averaged.map((confidence, index) => ({ letter: labels[index] ?? '', confidence })).filter(item => item.letter));
          const targetProbability = match.p;
          const matchScore = match.matchScore;
          const motionTarget = ['J', 'Z'].includes(targetRef.current.toUpperCase());
          const motionMatched = motionTarget && motionRef.current.detect(targetRef.current);
          const isMatch = motionTarget ? motionMatched : match.isMatch;
          const matchRule = match.rule;
          const currentOptions = optionsRef.current; const now = performance.now(); const fresh = now >= frameAt && now - frameAt <= 150; const eligible = isMatch && fresh && currentOptions.cameraStatus === 'live' && currentOptions.videoReadyState >= 2 && ['waiting', 'holding'].includes(currentOptions.status) && handFramesRef.current >= 5;
          if (eligible) { const delta = lastMatchAtRef.current ? frameAt - lastMatchAtRef.current : 0; holdMsRef.current = delta > 0 && delta <= 150 ? holdMsRef.current + delta : 0; lastMatchAtRef.current = frameAt; recordAcceptEvent('MATCH_FRAME', { target: targetRef.current.toUpperCase(), targetProbability, top3: smoothedTop3, frameAt, handVisible: true }); recordAcceptEvent('HOLD', { target: targetRef.current.toUpperCase(), holdMs: Math.round(holdMsRef.current), frameAt }); }
          else { holdMsRef.current = 0; lastMatchAtRef.current = 0; }
          let accepted = false;
          if (eligible && holdMsRef.current >= RECOGNITION_CONFIG.HOLD_MS) {
            const evidence: AcceptEvidence = { context: currentOptions.context, cameraStatus: currentOptions.cameraStatus, videoReadyState: currentOptions.videoReadyState, frameId: state.frameId + 1, frameAt, handVisible: true, landmarkCount: raw.length, handednessScore, target: targetRef.current.toUpperCase(), targetProbability, top3: smoothedTop3, holdMs: holdMsRef.current, consecutiveHandFrames: handFramesRef.current, motionDetected: motionTarget && motionMatched };
            console.info('[SignSlam] HOLD_REACHED', { target: evidence.target, holdMs: Math.round(evidence.holdMs), frameId: evidence.frameId });
            recordAcceptEvent('HOLD_REACHED', { target: evidence.target, holdMs: evidence.holdMs, frameId: evidence.frameId });
            recordAcceptEvent('ACCEPT_CALLED', { target: evidence.target, frameId: evidence.frameId });
            accepted = acceptAndAdvance(currentOptions.context, evidence, () => onAcceptedRef.current?.(evidence.target));
          }
          if (accepted) {
            holdMsRef.current = 0; lastMatchAtRef.current = 0; handFramesRef.current = 0; motionRef.current.reset(); clearClassifierPrediction(); votesRef.current = []; probabilityVotesRef.current = [];
            setState(value => ({ ...value, frameId: value.frameId + 1, frameAt: 0, target: targetRef.current, handednessScore: 0, letter: null, confidence: 0, targetProbability: 0, matchScore: 0, isMatch: false, matched: false, matchRule: null, top3: [], handVisible: false, landmarks: null, motionTrail: [], holdMs: 0, consecutiveHandFrames: 0 }));
            return;
          }
          setState(value => ({ ...value, frameId: value.frameId + 1, frameAt, target: targetRef.current, handednessScore, letter: motionMatched ? targetRef.current.toLowerCase() : smoothedLetter, confidence: motionMatched ? 1 : confidence, targetProbability, matchScore, isMatch, matched: false, matchRule: motionMatched ? 'threshold-and-top1' : matchRule, top3: smoothedTop3, landmarks: overlayLandmarks, motionTrail: motionRef.current.getTrail(targetRef.current), handVisible: true, holdMs: holdMsRef.current, consecutiveHandFrames: handFramesRef.current, error: null, debug: { ...value.debug, handsDetected, handedness, rawLandmarks: raw.slice(0, 3), normalizedLandmarks: normalized.slice(0, 9), classifier: getClassifierDebug(), lastError: null } }));
        }).catch(error => { if (active) reportError(error instanceof Error ? error.message : String(error)); }).finally(() => { busyRef.current = false; });
      } catch (error) { reportError(error instanceof Error ? error.message : String(error)); }
    };
    frameRef.current = requestAnimationFrame(loop);
    return () => { active = false; if (frameRef.current !== null) cancelAnimationFrame(frameRef.current); };
  }, [enabled, state.ready, video, reportError]);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      const now = performance.now(); if (now - debugLogAtRef.current < 1000) return; debugLogAtRef.current = now;
      const debug = { ...debugRef.current, classifier: getClassifierDebug() };
      console.info('[SignSlam] Pipeline', { camera: video ? { width: video.videoWidth, height: video.videoHeight, readyState: video.readyState } : 'video unavailable', mediapipe: { initialized: debug.initialized, http: debug.modelHttpStatus, delegate: debug.delegate, hands: debug.handsDetected, handedness: debug.handedness }, landmarks: { raw: debug.rawLandmarks, normalized: debug.normalizedLandmarks }, classifier: debug.classifier, lastError: debug.lastError });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [enabled, video]);

  const testSampleImage = useCallback(async () => {
    const imageUrl = '/letters/a.jpg';
    try {
      if (!landmarkerRef.current) throw new Error('HandLandmarker is not initialized; check its model and WASM status above.');
      const image = new Image(); image.src = imageUrl; await image.decode();
      // Dataset notebook cell 9 adds a 100px black border before landmark extraction.
      const padding = 100; const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth + padding * 2; canvas.height = image.naturalHeight + padding * 2;
      const context = canvas.getContext('2d')!; context.fillStyle = '#000'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, padding, padding);
      const timestamp = Math.max(performance.now(), timestampRef.current + .001); timestampRef.current = timestamp;
      const result = landmarkerRef.current?.detectForVideo(canvas, timestamp);
      const raw = result?.landmarks[0] as Point[] | undefined;
      if (!raw) throw new Error(`MediaPipe detected no hand in the dataset reference image ${imageUrl}.`);
      const normalized = normalizeLandmarks(raw);
      setState(value => ({ ...value, debug: { ...value.debug, sampleResult: 'Hand landmarks found; running classifier…', handsDetected: result?.landmarks.length ?? 0, handedness: result?.handednesses[0]?.[0]?.categoryName ?? 'unknown', rawLandmarks: raw.slice(0, 3), normalizedLandmarks: normalized.slice(0, 9) } }));
      const prediction = await predict(normalized, 'a');
      const sampleResult = `${prediction.letter.toUpperCase()} (${(prediction.confidence * 100).toFixed(1)}%) · expected A`;
      setState(value => ({ ...value, debug: { ...value.debug, sampleResult, handsDetected: result?.landmarks.length ?? 0, handedness: result?.handednesses[0]?.[0]?.categoryName ?? 'unknown', rawLandmarks: raw.slice(0, 3), normalizedLandmarks: normalized.slice(0, 9), classifier: getClassifierDebug(), lastError: null } }));
      console.info('[SignSlam] Sample image pipeline', { imageUrl, sampleResult, rawLandmarks: raw.slice(0, 3), normalizedLandmarks: normalized.slice(0, 9), classifier: getClassifierDebug() });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setState(value => ({ ...value, debug: { ...value.debug, sampleResult: `Failed: ${message}`, classifier: getClassifierDebug(), lastError: message } })); console.error(`[SignSlam] Sample image failed: ${message}`);
    }
  }, []);
  return { ...state, resetForAdvance, testSampleImage };
}

declare global { interface Window { __signSlamHandModelStatus?: number; __signSlamOrtWasmPaths?: unknown } }
