# SignSlam

## Project Overview

SignSlam is an interactive, gamified web app for learning American Sign Language (ASL) fingerspelling. It uses a webcam, MediaPipe hand tracking, and an ONNX letter classifier to provide real-time, on-device recognition in the browser. Learning progress, XP, and challenge data are stored locally in the browser.

The repository also contains a FastAPI prediction service, but the frontend recognition flow uses its bundled browser models and does not call that API.

## Application & User Flow

### Learning Hub (Guided Curriculum)

- The curriculum defines six alphabet lessons in five-letter groups, with the sixth lesson covering Z and reviewing A, E, I, O, and U.
- The current code also defines **Easy words 1, 2, and 3**. Later lessons are locked until the previous lesson is complete.
- The Quick Reference area shows the current target letter and a reference image. The camera stage shows the target and its reference hand shape while the drill is active.
- Select **Start camera** and allow browser camera access. The camera view has **Mirror** and **Full screen** controls.
- During a drill, the screen shows the detected letter, target confidence, a confidence bar, and the top three predictions. The UI can offer a hand-position or lighting hint; curriculum progression also provides skip controls.
- Successful signs update lesson progression, signs learned (out of 26), and total XP. Completing a lesson can award a lesson bonus.

### Daily Challenge — “Sign it. Say it.”

- The app selects five words for the day: three from the medium-hard list and two from the hard list. Words are signed one letter at a time, with a **10-second timer per letter** and retry/skip handling on timeout.
- The target hand reference is hidden initially and shown as `?`; the Hint control reveals it. The user can also choose **Practice mode** (no XP), select a random word difficulty (Medium-hard, Hard, or Mixed), shuffle the daily words for practice, skip or reset a word, and request a new random word.
- Starting a word opens the camera drill. The interface reports camera and recognition setup progress, including camera startup and model loading. If camera startup fails because permission is denied, no camera is found, or the camera is busy, it displays a reason and retry option.
- Daily challenge scoring awards 10 XP per recognized letter (subject to the current combo multiplier). Completing a word adds a difficulty-based bonus (80 XP for medium-hard or 130 XP for hard); a 25 XP bonus is also added when the word uses no hints or skips. Practice mode awards no XP.
- The page displays a 100 XP reward target, tracks daily completion and streaks, and awards progress badges. The `perfect-day` badge requires completing five daily words without hints or skips; it is not a per-word badge.

## How It Works (Technical Flow)

1. `CameraStage` starts the browser camera through `useCamera` and the shared recognizer in `recognition/engine.ts`.
2. `@mediapipe/tasks-vision` runs a one-hand `HandLandmarker` in VIDEO mode and extracts 21 landmarks from each accepted camera frame.
3. `normalizeLandmarks()` subtracts the wrist position and scales by the wrist-to-landmark-9 distance, creating 63 float values.
4. `classifier.ts` runs those values through the local `asl_model.onnx` using ONNX Runtime Web’s WASM execution provider. Five recent probability vectors are averaged for smoothing.
5. Static letters are accepted when the target is top-ranked and has at least 35% probability. J and Z use landmark motion history in `motionDetector.ts`, because the training notebook excludes these motion letters from its static classifier.
6. `acceptRule.ts` checks the target, frame freshness, camera/drill status, hand visibility, handedness, minimum hand frames, cooldown, and pose release. Accepted letters advance the learning or daily Zustand store; the UI renders the result.

All inference is implemented in the browser. The frontend code does not send webcam frames or landmark vectors to the FastAPI service. Model and runtime assets are served locally by the app. The service worker caches model, label, and runtime assets after successful same-origin requests, but does not cache the full HTML/JavaScript app shell; a cold offline launch is therefore not guaranteed.

## Tech Stack & Project Structure

| Area | Technologies / files |
|---|---|
| Frontend | React 18, TypeScript, Vite 6 |
| UI | CSS in `src/styles.css`, Framer Motion, Lucide icons |
| Hand tracking | MediaPipe Tasks Vision 0.10.35; local `hand_landmarker.task` and WASM files |
| Letter classification | ONNX Runtime Web 1.31.1; local `asl_model.onnx`, `classes.json`, and matching JSEP WASM runtime |
| App state | Zustand 5 with browser `localStorage` persistence |
| Backend (separate) | FastAPI, NumPy, Joblib; `backend/main.py` loads root-level `asl_model.pkl` |
| Training artifacts | `Untitled.ipynb`, `Dataset/`, `landmarks.csv`, `asl_model.pkl`; notebook uses OpenCV, MediaPipe, NumPy, pandas, and scikit-learn |

```text
repository/
├── backend/
│   └── main.py                 # Optional FastAPI health and prediction API
├── Dataset/                    # Image data used by the training notebook
├── Untitled.ipynb              # Landmark extraction and Random Forest training
├── asl_model.pkl               # Joblib/scikit-learn model
├── landmarks.csv               # Extracted landmark dataset
└── frontend/
    ├── index.html
    ├── package.json
    ├── public/
    │   ├── asl_model.onnx
    │   ├── classes.json
    │   ├── models/              # MediaPipe hand landmarker task
    │   ├── mediapipe/           # MediaPipe WASM runtime
    │   ├── ort/                 # ONNX Runtime WASM runtime
    │   ├── letters/             # Letter images used by camera stage
    │   ├── reference/           # Curriculum reference images
    │   └── service-worker.js
    └── src/
        ├── main.tsx             # React entry point
        ├── App.tsx              # Screen shell and startup tasks
        ├── components/           # Curriculum, challenge, profile, camera UI
        ├── config/               # Lesson, word, and recognition settings
        ├── lib/                  # Hooks, classifier, motion detector, stores
        └── recognition/          # Engine and acceptance flow
```

## Getting Started

### Prerequisites

- Node.js 20 or newer
- npm
- A webcam and a browser that supports `getUserMedia`

Camera access requires `localhost` during development or HTTPS when hosted. The frontend has no required environment variables in its Vite configuration.

### Install and run the frontend

From the frontend directory:

```sh
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite and allow camera access when prompted.

### Build and preview

```sh
npm run build
npm run preview
```

The package also defines `npm test`, which runs the Node test files under `frontend/tests/`.

### Optional backend

`backend/main.py` exposes `GET /health` and `POST /predict`. It expects FastAPI, Uvicorn, NumPy, and Joblib to be installed and expects `asl_model.pkl` to be available relative to the backend process working directory. There is no backend dependency manifest in the repository. The browser app does not require this service for its recognition flow.

### Notes on model assets

- The notebook extracts 21 MediaPipe landmarks, normalizes them relative to the wrist and palm, and trains a scikit-learn `RandomForestClassifier` on static letters. It excludes J and Z, which the browser handles with motion detection.
- The frontend README/model code expects `public/asl_model.onnx` to return a label and class probabilities for a 63-value `float32` input; `public/classes.json` provides the class order.
- `lib/poses.ts` can load optional pose templates from `/templates.json`, but that file is not included in the current repository tree and this helper is not part of the camera overlay acceptance path.
- The repository README previously described an ONNX export from the pickle, but no ONNX export script is included. The committed ONNX model is used directly by the frontend.
