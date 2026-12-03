import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSignRecognition } from '../lib/useSignRecognition';
import RecognitionDebugPanel, { type CameraDebug } from './RecognitionDebugPanel';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { recordRecognitionAudit } from '../lib/store';
import { useDailyStore } from '../lib/dailyStore';
import { useLearningStore } from '../lib/learningStore';
import { useGlobalStore } from '../lib/globalStore';
import { Icon } from './Icons';
import { RECOGNITION_CONFIG } from '../config/recognition';
import { useCamera } from '../lib/useCamera';
import { getEngine, subscribeEngine } from '../recognition/engine';
import { Check, Circle } from 'lucide-react';
import { getAcceptEvents, subscribeAcceptEvents } from '../recognition/acceptTrace';

type Props = { letter: string; roundKey?: string | number; autoStart?: boolean; wordMode?: boolean; learningWordMode?: boolean; onSkip?: (event: React.MouseEvent<HTMLButtonElement>) => void; onHint?: (event: React.MouseEvent<HTMLButtonElement>) => void; onManualNext?: () => void; onCameraFailure?: () => void; onPracticeWithoutCamera?: () => void; hintVisible?: boolean; showReference?: boolean; showTick?: boolean; showNextImage?: boolean; nextImageTarget?: string };
const CONNECTIONS: Array<[number, number]> = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

function playSuccessSound() {
  try {
    const AudioContextCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    const audio = new AudioContextCtor(); const oscillator = audio.createOscillator(); const gain = audio.createGain();
    oscillator.frequency.value = 740; gain.gain.value = 0.06; oscillator.connect(gain); gain.connect(audio.destination);
    oscillator.start(); oscillator.stop(audio.currentTime + 0.11); oscillator.onended = () => void audio.close();
  } catch (error) { console.info('[SignSlam] Success audio unavailable', error); }
}

export default function CameraStage({ letter, roundKey = 0, autoStart = false, wordMode = false, learningWordMode = false, onSkip, onHint, onManualNext, onCameraFailure, onPracticeWithoutCamera, hintVisible = false, showReference = true, showTick = false, showNextImage = false, nextImageTarget }: Props) {
  const { videoRef, status: cameraStatus, error: cameraError, start: startCamera, stop: stopCamera } = useCamera();
  const canvasRef = useRef<HTMLCanvasElement>(null); const cameraRef = useRef<HTMLDivElement>(null); const startAttemptRef = useRef(0); const runningRef = useRef(false); const roundRef = useRef<string | number | null>(null); const recentPredictionsRef = useRef<Array<{ letter: string; confidence: number }>>([]); const stableFramesRef = useRef(0); const releasedRef = useRef(true); const releaseSinceRef = useRef(0); const acceptedRef = useRef(false); const acceptedLetterRef = useRef(''); const matchHoldRef = useRef(0); const lastFrameAtRef = useRef(0); const lastMissAtRef = useRef(0); const lowConfidenceSinceRef = useRef(0); const processedFrameIdRef = useRef(0); const handFrameCountRef = useRef(0); const lastMatchFrameAtRef = useRef(0); const lastTrustedActionAtRef = useRef(0); const [hintOffered, setHintOffered] = useState(false); const [xpFloat, setXpFloat] = useState(false); const [mirror, setMirror] = useState(true); const [fullScreen, setFullScreen] = useState(false);
  const [message, setMessage] = useState('Camera is ready when you are'); const [hasHand, setHasHand] = useState(false); const [cameraReady, setCameraReady] = useState(false); const [banner, setBanner] = useState<'pass' | 'fail' | null>(null); const [fps, setFps] = useState(0); const [acceptEvents, setAcceptEvents] = useState(getAcceptEvents); const [debugVisible, setDebugVisible] = useState(() => new URLSearchParams(window.location.search).get('debug') === '1'); const [sampleTesting, setSampleTesting] = useState(false); const [acceptedTickKey, setAcceptedTickKey] = useState(0); const fpsFramesRef = useRef(0); const acceptedRoundKeyRef = useRef<string | number | null>(null); const holdReachedRef = useRef(false);
  const dailyStatus = useDailyStore(s => s.status); const dailyIndex = useDailyStore(s => s.letterIndex); const dailyWord = useDailyStore(s => s.currentWord); const dailyLastAcceptedAt = useDailyStore(s => s.lastAcceptedAt); const dailyLastAdvanceAt = useDailyStore(s => s.lastIndexAdvanceAt); const setDailyStatus = useDailyStore(s => s.setStatus); const setDailyAccuracy = useDailyStore(s => s.setAccuracy);
  const learningStatus = useLearningStore(s => s.status); const learningWord = useLearningStore(s => s.currentWord); const learningWordIndex = useLearningStore(s => s.currentWordIndex); const learningLetterIndex = useLearningStore(s => s.currentLetterIndex); const learningLastAcceptedAt = useLearningStore(s => s.lastAcceptedAt); const learningLastAdvanceAt = useLearningStore(s => s.lastIndexAdvanceAt); const setLearningStatus = useLearningStore(s => s.setStatus); const setLearningAccuracy = useLearningStore(s => s.setAccuracy);
  const accuracy = useGlobalStore(s => s.accuracySamples ? Math.round(s.accuracyTotal / s.accuracySamples) : 0); const status = wordMode ? dailyStatus : learningStatus; const currentWord = wordMode ? dailyWord : learningWord; const acceptedIndex = wordMode ? dailyIndex : learningWordMode ? learningWordIndex : learningLetterIndex; const activeTarget = ((wordMode || learningWordMode ? currentWord[acceptedIndex] : letter)?.toUpperCase() ?? '').slice(0, 1); const lastAcceptedAt = wordMode ? dailyLastAcceptedAt : learningLastAcceptedAt; const lastIndexAdvanceAt = wordMode ? dailyLastAdvanceAt : learningLastAdvanceAt; const setDrill = wordMode ? setDailyStatus : setLearningStatus; const setAccuracy = wordMode ? setDailyAccuracy : setLearningAccuracy; const reduceMotion = useReducedMotion(); const screenContext = wordMode ? 'daily' : 'learning';
  const onRecognitionAccepted = useCallback((target: string) => { acceptedRef.current = true; acceptedRoundKeyRef.current = roundKey; acceptedLetterRef.current = target; releasedRef.current = false; releaseSinceRef.current = 0; recentPredictionsRef.current = []; lowConfidenceSinceRef.current = 0; holdReachedRef.current = false; setXpFloat(true); if (showTick) setAcceptedTickKey(value => value + 1); setMessage(`Letter ${target} detected`); playSuccessSound(); }, [roundKey, showTick]);
  const recognition = useSignRecognition(videoRef.current, cameraReady, { target: activeTarget, context: wordMode ? 'daily-word' : learningWordMode ? 'learning-word' : 'lesson', cameraStatus, videoReadyState: videoRef.current?.readyState ?? 0, status, onAccepted: onRecognitionAccepted }, `${screenContext}:${roundKey}`);
  const nextReferenceTarget = !showNextImage ? '' : nextImageTarget?.toUpperCase() || ((wordMode || learningWordMode) ? currentWord[acceptedIndex + 1]?.toUpperCase() ?? '' : activeTarget ? String.fromCharCode(activeTarget.charCodeAt(0) + 1) : '');
  const [loadedReferenceTarget, setLoadedReferenceTarget] = useState('');
  useEffect(() => { if (!showNextImage) return; for (const target of [activeTarget, nextReferenceTarget]) { if (!/^[A-Z]$/.test(target)) continue; const image = new Image(); image.onload = () => { if (target === activeTarget) setLoadedReferenceTarget(target); }; image.src = `/letters/${target.toLowerCase()}.jpg`; } }, [activeTarget, nextReferenceTarget, showNextImage]);
  const [clockNow, setClockNow] = useState(() => performance.now()); const letterStartedAtRef = useRef(performance.now());
  const engineSnapshot = useSyncExternalStore(subscribeEngine, () => `${getEngine().getLoadingStage()}:${getEngine().getTimings().length}`, () => 'Loading');
  const engine = getEngine();
  const componentStartedAt = useRef(performance.now());
  const loggedTimingStages = useRef(new Set<string>());
  const engineTimings = engine.getTimings();
  const hasStage = (stageName: string) => engineTimings.some(item => item.stage === stageName && item.completed);
  const progressRows = [
    { label: 'Starting camera...', done: hasStage('getUserMedia') || cameraStatus === 'live' },
    { label: 'Loading hand model...', done: hasStage('wasm') && hasStage('handModel') && hasStage('landmarker') },
    { label: 'Loading letter model...', done: hasStage('onnx') && hasStage('classes') },
    { label: 'Ready!', done: engine.getReady() && cameraStatus === 'live' },
  ];
  useEffect(() => {
    const screenName = wordMode ? 'Daily Challenge' : 'Learning Hub';
    for (const timing of engine.getTimings()) {
      if (loggedTimingStages.current.has(timing.stage)) continue;
      loggedTimingStages.current.add(timing.stage);
      const reused = timing.completedAt < componentStartedAt.current;
      console.info(`[SignSlam] timing screen=${screenName} stage=${timing.stage} ms=${timing.ms} reused=${reused}`);
    }
  }, [cameraStatus, engineSnapshot, engine, wordMode]);
  const currentPredictionVisible = recognition.handVisible && recognition.target === activeTarget;
  const top1IsTarget = currentPredictionVisible && recognition.top3[0]?.letter.toUpperCase() === activeTarget;
  const currentRoundMatched = showTick && acceptedRef.current && acceptedRoundKeyRef.current === roundKey && (status === 'waiting' || status === 'holding');
  const detectedTone = currentRoundMatched ? 'detected-correct' : !currentPredictionVisible ? 'detected-none' : recognition.targetProbability >= RECOGNITION_CONFIG.ACCEPT_CONFIDENCE * .5 || top1IsTarget ? 'detected-uncertain' : 'detected-wrong';
  useEffect(() => { if (debugVisible) return subscribeAcceptEvents(() => setAcceptEvents(getAcceptEvents())); }, [debugVisible]);

  const detect = useCallback(async () => {
    const video = videoRef.current; const canvas = canvasRef.current;
      if (recognition.frameId === processedFrameIdRef.current) return;
    processedFrameIdRef.current = recognition.frameId;
    if (!cameraReady || !video || !canvas || video.readyState < 2) { matchHoldRef.current = 0; lastMatchFrameAtRef.current = 0; handFrameCountRef.current = 0; recordRecognitionAudit({ handVisible: false, targetProbability: 0, top3: [], frameId: recognition.frameId, frameAt: recognition.frameAt, target: activeTarget, holdMs: 0 }); return; }
    const frameNow = performance.now();
    const frameFresh = recognition.frameAt > 0 && frameNow >= recognition.frameAt && frameNow - recognition.frameAt <= 150;
    const validHand = currentPredictionVisible && recognition.landmarks?.length === 21 && recognition.handednessScore >= .5 && frameFresh;
    if (!validHand) { handFrameCountRef.current = 0; matchHoldRef.current = 0; lastMatchFrameAtRef.current = 0; recordRecognitionAudit({ handVisible: false, targetProbability: 0, top3: [], frameId: recognition.frameId, frameAt: recognition.frameAt, target: activeTarget, holdMs: 0 }); if (canvas.width && canvas.height) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height); const releaseState = wordMode ? useDailyStore.getState() : useLearningStore.getState(); if (!releasedRef.current && releaseState.lastAcceptedLetter === activeTarget && releaseState.lastAcceptedAt > 0) { if (!releaseSinceRef.current) releaseSinceRef.current = frameNow; if (frameNow - releaseSinceRef.current >= RECOGNITION_CONFIG.RELEASE_MS) { releasedRef.current = true; releaseSinceRef.current = 0; releaseState.releasePose(); } } if (('status' in releaseState ? releaseState.status : 'idle') === 'holding') releaseState.setStatus('waiting'); setHasHand(false); setMessage('Show your hand'); return; }
    handFrameCountRef.current++;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
      const width = video.videoWidth; const height = video.videoHeight;
      if (!width || !height) return;
      const canvasWidth = width; const canvasHeight = height;
      if (canvas.width !== canvasWidth || canvas.height !== canvasHeight) { canvas.width = canvasWidth; canvas.height = canvasHeight; }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    try {
      const hand = recognition.landmarks;
      if (!hand || hand.length !== 21) { setHasHand(false); matchHoldRef.current = 0; lastMatchFrameAtRef.current = 0; handFrameCountRef.current = 0; setMessage('Show your hand'); return; }
      setHasHand(true); setMessage(runningRef.current ? hintOffered ? 'Adjust your hand, try better lighting' : 'Hold the sign steady' : 'Hand detected \u2014 ready to start');
      // Video and canvas share the same intrinsic dimensions and CSS object-fit
      // frame; overlay coordinates are mapped back to the raw video pixels.
      const projectX = (x: number) => (mirror ? 1 - x : x) * canvas.width; const projectY = (y: number) => y * canvas.height;
      ctx.save();
      ctx.lineWidth = Math.max(2, canvas.width / 260); ctx.lineCap = 'round';
      const predictedCorrect = recognition.handVisible && recognition.isMatch;
      if (recognition.motionTrail.length > 1 && ["J", "Z"].includes(activeTarget)) { ctx.strokeStyle = "#22C55E"; ctx.lineWidth = Math.max(3, canvas.width / 180); ctx.beginPath(); recognition.motionTrail.forEach((point, index) => { if (!index) ctx.moveTo(projectX(point.x), projectY(point.y)); else ctx.lineTo(projectX(point.x), projectY(point.y)); }); ctx.stroke(); }
      for (const [a, b] of CONNECTIONS) { ctx.strokeStyle = predictedCorrect ? '#22C55E' : '#EF4444'; ctx.beginPath(); ctx.moveTo(projectX(hand[a]!.x), projectY(hand[a]!.y)); ctx.lineTo(projectX(hand[b]!.x), projectY(hand[b]!.y)); ctx.stroke(); }
      let closeCount = 0;
      hand.forEach(point => { if (predictedCorrect) closeCount++; ctx.fillStyle = predictedCorrect ? '#22C55E' : '#EF4444'; ctx.beginPath(); ctx.arc(projectX(point.x), projectY(point.y), Math.max(4, canvas.width / 120), 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); });
      const wrist = hand[0]!; const detected = recognition.letter?.toUpperCase() ?? '?'; ctx.font = `700 ${Math.max(24, canvas.width / 16)}px Inter, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 5; ctx.strokeStyle = '#111827'; ctx.fillStyle = '#fff'; const labelX = projectX(wrist.x) + 14; const labelY = projectY(wrist.y) - 7; ctx.strokeText(detected, labelX, labelY); ctx.fillText(detected, labelX, labelY); ctx.restore();
      const currentAccuracy = Math.round((closeCount / 21) * 100); setAccuracy(currentAccuracy);
      if (closeCount > 0) useGlobalStore.getState().recordAccuracy(currentAccuracy);
      if (runningRef.current && currentPredictionVisible) {
        const now = performance.now(); const currentStore = wordMode ? useDailyStore.getState() : useLearningStore.getState();
        recordRecognitionAudit({ handVisible: true, targetProbability: recognition.targetProbability, top3: recognition.top3, frameId: recognition.frameId, frameAt: recognition.frameAt, target: activeTarget, holdMs: recognition.holdMs });
        lastFrameAtRef.current = now;
        if (top1IsTarget && recognition.targetProbability < RECOGNITION_CONFIG.ACCEPT_CONFIDENCE) { if (!lowConfidenceSinceRef.current) lowConfidenceSinceRef.current = now; if (!hintOffered && now - lowConfidenceSinceRef.current >= RECOGNITION_CONFIG.LOW_CONFIDENCE_HINT_MS) { setHintOffered(true); setMessage('Adjust your hand, try better lighting'); } }
        else lowConfidenceSinceRef.current = 0;
        const sameAsPrevious = currentStore.lastAcceptedLetter === activeTarget && currentStore.lastAcceptedAt > 0;
        if (!sameAsPrevious) { releasedRef.current = true; releaseSinceRef.current = 0; }
        else if (!releasedRef.current && !recognition.isMatch) { if (!releaseSinceRef.current) releaseSinceRef.current = now; if (now - releaseSinceRef.current >= RECOGNITION_CONFIG.RELEASE_MS) { releasedRef.current = true; (wordMode ? useDailyStore.getState() : useLearningStore.getState()).releasePose(); } }
        else if (recognition.isMatch) releaseSinceRef.current = 0;
      }
    } catch { setMessage('Could not read the camera frame. Try reloading the page.'); }
  }, [activeTarget, cameraStatus, currentPredictionVisible, hintOffered, letter, recognition, setAccuracy, status, top1IsTarget, wordMode]);

  useEffect(() => { if (!cameraReady) return; fpsFramesRef.current++; void detect(); }, [cameraReady, detect]);
  useEffect(() => { const timer = window.setInterval(() => { setFps(fpsFramesRef.current); fpsFramesRef.current = 0; }, 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { const redraw = () => { const video = videoRef.current; const canvas = canvasRef.current; if (video && canvas && video.videoWidth && video.videoHeight) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; void detect(); } }; window.addEventListener('resize', redraw); window.addEventListener('orientationchange', redraw); return () => { window.removeEventListener('resize', redraw); window.removeEventListener('orientationchange', redraw); }; }, [detect]);

  const start = async () => {
    const attempt = ++startAttemptRef.current;
    setCameraReady(false); setDrill('loading'); setMessage('Allow camera access in your browser');
    const cameraPromise = startCamera();
    let timeoutId = 0; let timedOutStage = '';
    const timedOut = await Promise.race([cameraPromise.then(() => false), new Promise<boolean>(resolve => { timeoutId = window.setInterval(() => { const slow = engine.getSlowestLoadingStage(); if (slow && slow.elapsedMs >= 8000) { timedOutStage = slow.name; window.clearInterval(timeoutId); resolve(true); } }, 100); })]);
    window.clearInterval(timeoutId);
    if (timedOut) {
      const expiredAttempt = ++startAttemptRef.current;
      void cameraPromise.then(() => { if (startAttemptRef.current === expiredAttempt) stopCamera(); });
      setDrill('failed'); setMessage(`Still ${timedOutStage.toLowerCase()}. Retry or practice without the camera.`); onCameraFailure?.(); return;
    }
    const opened = await cameraPromise;
    if (attempt !== startAttemptRef.current) return;
    if (!opened) { setDrill('failed'); setMessage(cameraError ?? 'Camera could not start. Check browser permissions and whether another app is using it.'); onCameraFailure?.(); return; }
      runningRef.current = true; setCameraReady(true); setAccuracy(0); acceptedRef.current = false; acceptedRoundKeyRef.current = null; holdReachedRef.current = false; releasedRef.current = true; stableFramesRef.current = 0; recentPredictionsRef.current = []; matchHoldRef.current = 0; lastFrameAtRef.current = 0; handFrameCountRef.current = 0; lastMatchFrameAtRef.current = 0; processedFrameIdRef.current = recognition.frameId; lowConfidenceSinceRef.current = 0; setHintOffered(false); setDrill('waiting'); setBanner(null); setMessage(recognition.ready ? 'Show one hand in the frame' : 'Camera preview on. Loading recognition model......');
      
  };
  const retryLetter = () => { acceptedRef.current = false; acceptedRoundKeyRef.current = null; holdReachedRef.current = false; releasedRef.current = true; releaseSinceRef.current = 0; stableFramesRef.current = 0; recentPredictionsRef.current = []; matchHoldRef.current = 0; handFrameCountRef.current = 0; lastMatchFrameAtRef.current = 0; processedFrameIdRef.current = recognition.frameId; lowConfidenceSinceRef.current = 0; setHintOffered(false); setBanner(null); setDrill('waiting'); runningRef.current = true;  };
  useEffect(() => { if (!cameraReady || !['running', 'waiting', 'holding'].includes(status)) return; if (roundRef.current === roundKey && lastAcceptedAt === 0) return; const activeStore = wordMode ? useDailyStore.getState() : useLearningStore.getState(); roundRef.current = roundKey; acceptedRef.current = false; acceptedRoundKeyRef.current = null; holdReachedRef.current = false; releasedRef.current = activeStore.poseReleased; stableFramesRef.current = 0; recentPredictionsRef.current = []; matchHoldRef.current = 0; handFrameCountRef.current = 0; lastMatchFrameAtRef.current = 0; processedFrameIdRef.current = recognition.frameId; lastMissAtRef.current = 0; lastFrameAtRef.current = 0; lowConfidenceSinceRef.current = 0; setHintOffered(false); setBanner(null); runningRef.current = true; }, [letter, roundKey, cameraReady, status, lastAcceptedAt, recognition.frameId]);
  const stop = () => { startAttemptRef.current++; acceptedRef.current = false; runningRef.current = false; setCameraReady(false); stopCamera(); setDrill('idle'); setMessage('Camera is ready when you are'); };
  useEffect(() => { if (status === 'idle') { startAttemptRef.current++; acceptedRef.current = false; runningRef.current = false; setCameraReady(false);  stopCamera(); } }, [status, stopCamera]);
  useEffect(() => () => { startAttemptRef.current++; runningRef.current = false; }, []);
  const autoStartAttempted = useRef(false);
  const loopRecoveryAttempted = useRef(false);
  const [showRetryCamera, setShowRetryCamera] = useState(false);
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => { if (autoStart && !autoStartAttempted.current) { autoStartAttempted.current = true; void start(); } }, [autoStart]);
  useEffect(() => {
    if (!(wordMode || learningWordMode) || cameraStatus !== 'live') { setShowRetryCamera(false); return; }
    const timer = window.setTimeout(() => {
      const loopRunning = cameraReady && recognition.ready && !!videoRef.current && videoRef.current.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
      if (loopRunning) { loopRecoveryAttempted.current = false; return; }
      if (!loopRecoveryAttempted.current) { loopRecoveryAttempted.current = true; console.warn('[SignSlam] Daily Challenge detection loop did not start within 3 seconds; retrying once'); void startRef.current(); }
      else setShowRetryCamera(true);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [wordMode, learningWordMode, cameraStatus, cameraReady, recognition.ready]);
  const live = status === 'running' || status === 'waiting' || status === 'holding' || status === 'loading' || currentRoundMatched;
  const video = videoRef.current; const track = (video?.srcObject as MediaStream | null)?.getVideoTracks()[0];
  const cameraDebug: CameraDebug = { permission: cameraStatus, trackReadyState: track?.readyState ?? 'none', videoWidth: video?.videoWidth ?? 0, videoHeight: video?.videoHeight ?? 0, videoReadyState: video?.readyState ?? 0, fps };
  const cameraStatusMessage = cameraStatus === 'requesting' ? 'Allow camera access in your browser' : cameraStatus === 'denied' ? 'Camera permission denied. Allow access in browser settings, then retry.' : cameraStatus === 'notFound' ? 'No camera found. Connect a camera and retry.' : cameraStatus === 'busy' ? 'Camera is in use by another app. Close it and retry.' : cameraStatus === 'insecure' ? 'Camera access requires HTTPS or localhost.' : cameraStatus === 'error' ? cameraError ?? 'Camera could not start. Retry.' : cameraStatus === 'live' ? message : 'Tap Start camera to begin';
  const debugConsoleRef = useRef({ camera: cameraDebug, pipeline: recognition.debug, acceptance: { target: activeTarget, p: currentPredictionVisible ? recognition.targetProbability : 0, top1: currentPredictionVisible ? recognition.top3[0] ?? null : null, top3: currentPredictionVisible ? recognition.top3 : [], holdMs: recognition.holdMs, threshold: RECOGNITION_CONFIG.ACCEPT_CONFIDENCE * 100, holdTargetMs: RECOGNITION_CONFIG.HOLD_MS } });
  debugConsoleRef.current = { camera: cameraDebug, pipeline: recognition.debug, acceptance: { target: activeTarget, p: currentPredictionVisible ? recognition.targetProbability : 0, top1: currentPredictionVisible ? recognition.top3[0] ?? null : null, top3: currentPredictionVisible ? recognition.top3 : [], holdMs: recognition.holdMs, threshold: RECOGNITION_CONFIG.ACCEPT_CONFIDENCE * 100, holdTargetMs: RECOGNITION_CONFIG.HOLD_MS } };
   const acceptBlockReason = status === 'passed' || status === 'failed' || status === 'idle' || status === 'loading' || !['waiting', 'holding'].includes(status) ? 'LOCKED' : cameraStatus !== 'live' || (video?.readyState ?? 0) < 2 ? 'LOCKED' : !currentPredictionVisible || recognition.landmarks?.length !== 21 || recognition.handednessScore < .5 || !recognition.frameAt || performance.now() - recognition.frameAt > 150 ? 'NO_HAND' : !top1IsTarget ? 'TARGET_NOT_TOP1' : recognition.targetProbability < RECOGNITION_CONFIG.ACCEPT_CONFIDENCE ? 'BELOW_THRESHOLD' : lastIndexAdvanceAt > 0 && performance.now() - lastIndexAdvanceAt < RECOGNITION_CONFIG.ADVANCE_COOLDOWN_MS ? 'COOLDOWN' : (wordMode ? useDailyStore.getState() : useLearningStore.getState()).lastAcceptedLetter === activeTarget && !(wordMode ? useDailyStore.getState() : useLearningStore.getState()).poseReleased ? 'WAITING_FOR_POSE_RELEASE' : recognition.consecutiveHandFrames < 5 ? 'LOCKED' : recognition.holdMs < RECOGNITION_CONFIG.HOLD_MS ? 'HOLD_NOT_REACHED' : 'NONE';
   const dailyDebugRef = useRef({ cameraStatus, videoReadyState: video?.readyState ?? 0, videoWidth: video?.videoWidth ?? 0, videoHeight: video?.videoHeight ?? 0, loopRunning: cameraStatus === 'live' && cameraReady && recognition.ready, fps, handsDetected: recognition.debug.handsDetected, currentWord, letterIndex: acceptedIndex, target: activeTarget, top3: currentPredictionVisible ? recognition.top3 : [], targetProbability: currentPredictionVisible ? recognition.targetProbability : 0, holdMs: recognition.holdMs, consecutiveHandFrames: recognition.consecutiveHandFrames, handednessScore: recognition.handednessScore, frameAgeMs: recognition.frameAt ? Math.round(performance.now() - recognition.frameAt) : null, acceptBlockReason });
   dailyDebugRef.current = { cameraStatus, videoReadyState: video?.readyState ?? 0, videoWidth: video?.videoWidth ?? 0, videoHeight: video?.videoHeight ?? 0, loopRunning: cameraStatus === 'live' && cameraReady && recognition.ready, fps, handsDetected: recognition.debug.handsDetected, currentWord, letterIndex: acceptedIndex, target: activeTarget, top3: currentPredictionVisible ? recognition.top3 : [], targetProbability: currentPredictionVisible ? recognition.targetProbability : 0, holdMs: recognition.holdMs, consecutiveHandFrames: recognition.consecutiveHandFrames, handednessScore: recognition.handednessScore, frameAgeMs: recognition.frameAt ? Math.round(performance.now() - recognition.frameAt) : null, acceptBlockReason };
   useEffect(() => { if (!debugVisible) return; const timer = window.setInterval(() => console.info('[SignSlam] Daily Challenge detection', dailyDebugRef.current), 1000); return () => window.clearInterval(timer); }, [debugVisible]);
  useEffect(() => { letterStartedAtRef.current = performance.now(); }, [roundKey]);
  useEffect(() => { const timer = window.setInterval(() => setClockNow(performance.now()), 250); return () => window.clearInterval(timer); }, []);
  const showNextLetter = !wordMode && !learningWordMode && ['running', 'waiting', 'holding'].includes(status) && ((lastAcceptedAt > 0 && clockNow - lastAcceptedAt < 5000) || clockNow - letterStartedAtRef.current >= 5000);
  const runSampleTest = async () => { setSampleTesting(true); await recognition.testSampleImage(); setSampleTesting(false); };

   return <div className="drill-wrap">
    <div className={`camera-stage ${live ? 'camera-stage-live' : ''} ${fullScreen ? 'camera-stage-fullscreen' : ''}`} ref={cameraRef} style={{ '--camera-mirror': mirror ? -1 : 1 } as React.CSSProperties}>
      <video ref={videoRef} className="camera-video" playsInline muted onLoadedMetadata={() => { const video = videoRef.current; const canvas = canvasRef.current; if (video && canvas) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; } }} />
      <canvas ref={canvasRef} className="camera-canvas" aria-label="Live hand landmark overlay" />
      {!live && <div className="camera-placeholder"><div className="camera-placeholder-icon"><Icon name={cameraStatus === 'denied' || cameraStatus === 'error' ? 'close' : 'camera'} /></div><span>{cameraStatus === 'live' ? 'Camera preview is active' : cameraStatusMessage}</span></div>}
      <div className="camera-top-label"><span className={`live-indicator ${live ? 'is-live' : ''}`} />{live ? 'LIVE CAMERA' : 'CAMERA PREVIEW'}</div>
      {(status === 'running' || status === 'waiting' || status === 'holding') && <div className="accuracy-chip">{accuracy}% accuracy</div>}
      <div className="camera-view-tools"><button type="button" className="camera-tool" aria-label={mirror ? 'Turn mirror camera off' : 'Turn mirror camera on'} aria-pressed={mirror} onClick={() => setMirror(value => !value)}><Icon name="mirror"/><span>{mirror ? 'Mirror on' : 'Mirror off'}</span></button><button type="button" className="camera-tool" aria-label={fullScreen ? 'Exit full screen camera' : 'View camera full screen'} aria-pressed={fullScreen} onClick={() => { setFullScreen(value => !value); if (!fullScreen) void cameraRef.current?.requestFullscreen?.(); else if (document.fullscreenElement) void document.exitFullscreen(); }}><Icon name="expand"/><span>{fullScreen ? 'Exit full screen' : 'Full screen'}</span></button></div>
      <div className="camera-status" role="status"><span className={`status-dot ${cameraStatus === 'live' && hasHand ? 'status-dot-green' : ''}`} />{cameraStatusMessage}{(cameraStatus === 'denied' || cameraStatus === 'notFound' || cameraStatus === 'busy' || cameraStatus === 'error' || status === 'failed') && <button type="button" className="camera-retry" onClick={event => { if (event.isTrusted) void (cameraStatus === 'live' ? retryLetter() : start()); }}>Retry</button>}</div>
      {(status === 'loading' || status === 'failed') && <div className="recognizer-progress" aria-live="polite"><strong>{engine.getLoadingStage()}</strong>{progressRows.map(row => <span key={row.label}>{row.done ? <Check size={11} aria-hidden="true"/> : <Circle size={11} aria-hidden="true"/>} {row.label.replace('...', '')}</span>)}</div>}
      <AnimatePresence>{banner && <motion.div className={`result-banner ${banner}`} initial={{ opacity: 0, y: 12, scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10 }}><span className="result-icon">{banner === 'pass' ? <Icon name="check" /> : <Icon name="refresh" />}</span><div><strong>{banner === 'pass' ? 'Nailed it!' : 'Not quite!'}</strong><small>{banner === 'pass' ? 'Sign recognized \u00b7 streak extended' : "Keep practicing, you've got this"}</small></div><button type="button" aria-label="Dismiss result" onClick={() => setBanner(null)}><Icon name="close" /></button></motion.div>}</AnimatePresence>
    </div>
    <div className={"detected-layout"} aria-live="polite"><section className={"detected-panel " + detectedTone}><div className="detected-main"><span className="detected-caption">DETECTED LETTER</span><motion.strong className="detected-letter-value" animate={currentRoundMatched && !reduceMotion ? { scale: [1, 1.15, 1] } : { scale: 1 }} transition={{ duration: .45 }}>{currentRoundMatched ? acceptedLetterRef.current : currentPredictionVisible ? recognition.letter?.toUpperCase() ?? '--' : '--'}</motion.strong><span className="detected-confidence">{currentRoundMatched ? <><Icon name="check"/> Letter detected: {acceptedLetterRef.current}</> : currentPredictionVisible ? "Target " + Math.round(recognition.targetProbability * 100) + "%" : "No hand detected"}</span><div className="confidence-track target-confidence-track"><i style={{ width: currentRoundMatched ? '100%' : Math.round((currentPredictionVisible ? recognition.targetProbability : 0) * 100) + "%" }}/><b aria-hidden="true" style={{ left: RECOGNITION_CONFIG.ACCEPT_CONFIDENCE * 100 + "%" }}/></div>{xpFloat && <AnimatePresence><motion.span className="xp-float" initial={reduceMotion ? false : { opacity: 0, y: 6 }} animate={reduceMotion ? {} : { opacity: [0, 1, 0], y: -22 }} transition={{ duration: .85 }} onAnimationComplete={() => setXpFloat(false)} key="accepted-xp">+10 XP</motion.span></AnimatePresence>}</div><div className="detected-status">{currentRoundMatched ? "Matched!" : !currentPredictionVisible ? "Show your hand" : recognition.targetProbability >= RECOGNITION_CONFIG.ACCEPT_CONFIDENCE && !top1IsTarget ? "Keep going, " + Math.round(recognition.targetProbability * 100) + "% (target must be top-1)" : "Keep going, " + Math.round(recognition.targetProbability * 100) + "% (need " + Math.round(RECOGNITION_CONFIG.ACCEPT_CONFIDENCE * 100) + "%)"}</div>{showTick && acceptedTickKey > 0 && <AnimatePresence mode="wait"><motion.span key={acceptedTickKey} className="learning-accepted-tick" style={{ display: 'block', color: '#168344', textAlign: 'center', fontSize: 11, fontWeight: 800 }} initial={reduceMotion ? false : { opacity: 0, y: 5 }} animate={reduceMotion ? { opacity: 1 } : { opacity: [0, 1, 0], y: [5, 0, -5] }} transition={{ duration: reduceMotion ? 0 : .45 }}><Icon name="check"/> {acceptedLetterRef.current} completed</motion.span></AnimatePresence>}<div className="top-predictions"><span>TOP PREDICTIONS</span>{currentPredictionVisible && recognition.top3.length ? recognition.top3.map(item => <i key={item.letter}>{item.letter.toUpperCase()} <b>{Math.round(item.confidence * 100)}%</b></i>) : <i>Waiting for a hand</i>}</div></section><section className="target-panel"><span className="detected-caption">TARGET</span><strong>{activeTarget}</strong>{showReference ? <img key={activeTarget} src={`/letters/${activeTarget.toLowerCase()}.jpg`} alt={`Reference ASL hand shape for letter ${activeTarget}`} onLoad={() => { if (showNextImage) setLoadedReferenceTarget(activeTarget); }} style={showNextImage ? { opacity: loadedReferenceTarget === activeTarget ? 1 : 0, transition: 'opacity 160ms ease' } : undefined}/> : <div className="dataset-image-fallback" aria-label="Reference hidden until hint">?</div>}<span>Match this hand shape</span></section></div>
    {hintOffered && live && <div className="recognition-hint" role="status">Adjust your hand, try better lighting.<button type="button" className="secondary-button" onClick={event => { if (event.isTrusted) onHint?.(event); }}>Show hint</button></div>}
    {status === 'failed' && message.includes('Retry or practice') && <div className="recognition-hint" role="alert">{message}<button type="button" className="secondary-button" onClick={event => { if (event.isTrusted) void start(); }}>Retry</button><button type="button" className="secondary-button" onClick={event => { if (event.isTrusted) onPracticeWithoutCamera?.(); }}>Practice without camera</button></div>}
    {(wordMode || learningWordMode) && <div className="built-word" aria-live="polite"><span>WORD SO FAR</span><strong>{currentWord.split('').map((char, index) => index < acceptedIndex ? char : '_').join(' ')}</strong></div>}
    <div className="drill-controls"><button type="button" className="primary-button drill-button" onClick={live ? stop : cameraReady ? retryLetter : start} disabled={status === 'loading'}>{status === 'loading' ? <><span className="spinner"/> PREPARING CAMERA</> : live ? <><span className="button-square" /> END CAMERA</> : <><Icon name="play"/> START CAMERA</>}</button>{showNextLetter && <button type="button" className="secondary-button" onClick={event => { if (!event.isTrusted || !onManualNext) return; const now = performance.now(); if (now - lastTrustedActionAtRef.current < 350) return; lastTrustedActionAtRef.current = now; onManualNext(); }} aria-label="Next letter">Next letter <Icon name="arrow"/></button>}<button type="button" className="secondary-button" onClick={event => { if (event.isTrusted) onHint?.(event); }} disabled={!onHint}><Icon name="spark"/> Hint</button><button type="button" className="secondary-button" onClick={event => { if (event.isTrusted) onSkip?.(event); }} disabled={!onSkip}>Skip</button></div>
    {debugVisible && <div className="engine-timing-debug" data-snapshot={engineSnapshot}><strong>Recognizer stage: {engine.getLoadingStage()}</strong>{engine.getTimings().map(item => <span key={item.stage}>{item.stage}: {item.ms} ms {item.completed ? <Check size={11} aria-label="completed"/> : 'failed'}</span>)}</div>}
    {debugVisible && <section className="engine-timing-debug" aria-label="Last 10 accept events"><strong>Last 10 accept events</strong>{acceptEvents.map(event => <span key={event.sequence}>{event.type} | {JSON.stringify(event)}</span>)}</section>}
    {debugVisible && wordMode && <section className="engine-timing-debug daily-live-debug" aria-label="Daily Challenge live detection diagnostics"><strong>Daily Challenge detection</strong><span>Camera: {cameraStatus} ? video.readyState {video?.readyState ?? 0} ? {video?.videoWidth ?? 0} ? {video?.videoHeight ?? 0}</span><span>Loop: {cameraStatus === 'live' && cameraReady && recognition.ready ? 'yes' : 'no'} ? {fps} FPS ? hands {recognition.debug.handsDetected}</span><span>Word: {currentWord || '(none)'} ? letterIndex: {acceptedIndex} ? target: {activeTarget || '(none)'}</span><span>Top 3: {recognition.top3.map(item => `${item.letter.toUpperCase()} ${(item.confidence * 100).toFixed(1)}%`).join(', ') || 'waiting'}</span><span>Target probability: {(recognition.targetProbability * 100).toFixed(1)}% ? hold {Math.round(matchHoldRef.current)}/{RECOGNITION_CONFIG.HOLD_MS} ms ? hand frames {recognition.consecutiveHandFrames} ? handedness {recognition.handednessScore.toFixed(2)} ? frame age {recognition.frameAt ? Math.round(performance.now() - recognition.frameAt) : '--'} ms ? accept blocked: {acceptBlockReason}</span>{showRetryCamera && <button type="button" className="secondary-button" onClick={() => { loopRecoveryAttempted.current = false; setShowRetryCamera(false); void start(); }}>Retry camera</button>}</section>}
    {debugVisible && <RecognitionDebugPanel debug={recognition.debug} camera={cameraDebug} acceptance={{ target: activeTarget, p: recognition.targetProbability, top1: recognition.top3[0] ? recognition.top3[0].letter.toUpperCase() + " " + (recognition.top3[0].confidence * 100).toFixed(1) + "%" : "--", top3: recognition.top3.map(item => item.letter.toUpperCase() + " " + (item.confidence * 100).toFixed(1) + "%").join(", ") || "--", holdMs: recognition.holdMs, threshold: RECOGNITION_CONFIG.ACCEPT_CONFIDENCE * 100, holdTargetMs: RECOGNITION_CONFIG.HOLD_MS }} onClose={() => setDebugVisible(false)} onTestSample={() => void runSampleTest()} testing={sampleTesting}/>}
  </div>;
}
