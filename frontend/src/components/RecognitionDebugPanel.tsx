import type { RecognitionDebug } from '../lib/useSignRecognition';

export type CameraDebug = { permission: string; trackReadyState: string; videoWidth: number; videoHeight: number; videoReadyState: number; fps: number };
function Dot({ ok }: { ok: boolean }) { return <i className={`debug-dot ${ok ? 'debug-dot-ok' : 'debug-dot-error'}`} aria-label={ok ? 'stage healthy' : 'stage needs attention'}/>; }
const format = (value: unknown) => JSON.stringify(value, null, 2);

export default function RecognitionDebugPanel({ debug, camera, acceptance, onClose, onTestSample, testing }: { debug: RecognitionDebug; camera: CameraDebug; acceptance: { target: string; p: number; top1: string; top3: string; holdMs: number; holdTargetMs: number; threshold: number }; onClose: () => void; onTestSample: () => void; testing: boolean }) {
  const mpOk = debug.initialized && debug.modelHttpStatus === 200;
  const cameraOk = camera.trackReadyState === 'live' && camera.videoWidth > 0 && camera.videoHeight > 0 && camera.videoReadyState === 4;
  const landmarkOk = debug.handsDetected > 0 && debug.rawLandmarks.length === 3 && debug.normalizedLandmarks.length === 9;
  const classifierOk = debug.classifier.sessionLoaded && debug.classifier.inputName !== '' && debug.classifier.inputShape?.join(',') === '1,63' && debug.classifier.outputNames.length >= 2;
  return <section className="recognition-debug" aria-label="Recognition pipeline diagnostics">
    <header><div><strong>Recognition diagnostics</strong><span>Live pipeline · details logged as [SignSlam]</span></div><button type="button" onClick={onClose} aria-label="Hide diagnostics">Hide</button></header>
    <div className="debug-stages">
      <article><h4><Dot ok={cameraOk}/> 1. Camera</h4><p>Permission: <b>{camera.permission}</b></p><p>Track readyState: <b>{camera.trackReadyState}</b></p><p>Video: <b>{camera.videoWidth} × {camera.videoHeight}</b> · readyState <b>{camera.videoReadyState}/4</b></p><p>Detection loop: <b>{camera.fps} FPS</b></p></article>
      <article><h4><Dot ok={mpOk}/> 2. MediaPipe</h4><p>HandLandmarker: <b>{debug.initialized ? 'initialized' : 'not initialized'}</b></p><p>Model: <code>{debug.modelUrl}</code></p><p>HTTP: <b>{debug.modelHttpStatus ?? 'not requested'}</b> · delegate <b>{debug.delegate}</b></p><p>Hands this frame: <b>{debug.handsDetected}</b> · handedness <b>{debug.handedness}</b></p></article>
      <article><h4><Dot ok={landmarkOk}/> 3. Landmarks</h4><p>First 3 raw [x,y,z]:</p><pre>{format(debug.rawLandmarks.map(({ x, y, z }) => ({ x, y, z })))}</pre><p>First 3 normalized [x,y,z]:</p><pre>{format(debug.normalizedLandmarks)}</pre></article>
      <article><h4><Dot ok={classifierOk}/> 4. Classifier / ONNX</h4><p>Session: <b>{debug.classifier.sessionLoaded ? 'loaded' : 'not loaded'}</b> · model HTTP <b>{debug.classifier.modelHttpStatus ?? 'not requested'}</b> · classes HTTP <b>{debug.classifier.classesHttpStatus ?? 'not requested'}</b></p><p>Input <b>{debug.classifier.inputName || '(unknown)'}</b> · shape {format(debug.classifier.inputShape)} · {debug.classifier.inputType || '(unknown)'}</p><p>Outputs: <b>{debug.classifier.outputNames.join(', ') || '(none)'}</b></p><p>Raw output:</p><pre>{format(debug.classifier.rawOutput)}</pre><p>Top 3:</p><pre>{format(debug.classifier.top3)}</pre></article>
      <article className="debug-error-stage"><h4><Dot ok={!debug.lastError}/> 5. Last error</h4><p>{debug.lastError ?? 'No pipeline errors reported.'}</p></article>
    </div>
    <footer className="debug-footer"><div><b>Target match</b> · target {acceptance.target} p={acceptance.p.toFixed(3)} · top1 {acceptance.top1} · top3 {acceptance.top3} · hold {Math.round(acceptance.holdMs)}/{acceptance.holdTargetMs} ms · threshold {acceptance.threshold}%</div><button type="button" className="secondary-button" onClick={onTestSample} disabled={testing}>{testing ? 'Testing sample…' : 'Test with sample image (A)'}</button><span>Sample image result: <b>{debug.sampleResult}</b></span></footer>
  </section>;
}
