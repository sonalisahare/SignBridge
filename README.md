# Signbridge

A responsive, free, privacy-first ASL fingerspelling and everyday-sign learning app built with React and Vite. No sign-in is required. Signbridge is installable as a Progressive Web App (PWA) on phones and desktops, and is also packaged as a portable Windows x64 executable.

## Run

For a Windows/VS Code walkthrough (website, desktop app, prerequisites and source layout), see [VS_CODE_GUIDE.md](VS_CODE_GUIDE.md). The `npm run python` script works on Windows and Linux.

```sh
npm install
npm run dev
```

Open the URL printed by Vite. Camera access requires HTTPS or localhost. The development server binds to `0.0.0.0` and permits preview hosts.

```sh
npm run build
npm run preview
```

## Install as an app

Use the **Download app** button in the top bar. If your browser supports installation, it opens the native install prompt. Otherwise, follow the in-app instructions:

- **Android / Chrome:** Menu → Add to Home screen → Install.
- **iPhone / iPad:** Safari → Share → Add to Home Screen.
- **Desktop / Chrome or Edge:** Menu → Install Signbridge / Apps → Install this site as an app.

Open the app in a normal browser tab if an embedded preview blocks installation. HTTPS (or localhost for development) is required. The service worker caches the app, recognition models, photos, and videos for offline use. The first offline download may take a little time; progress is shown in the install dialog.

## Windows portable app

The single-file executable is available at `downloads/Signbridge-Windows-x64-UPDATED.exe` after building. Download it, then double-click to launch. It extracts to a temporary folder and does not require a web server or internet connection. The recognition models, fonts, photos, and videos are bundled. Allow camera access when prompted; Windows may also require enabling camera access under Privacy & security → Camera. The executable is unsigned, so Windows SmartScreen may show a warning. Only run builds you trust.

To rebuild: `npm run build:win` (the build script copies the artifact to `downloads/`). The Electron packaging entry is `electron/main.cjs`, with a sandboxed preload at `electron/preload.cjs`. The Windows build is x64. The portable target uses NSIS and the Electron runtime.

## Features

- Local webcam hand tracking with MediaPipe (21 landmarks).
- ASL alphabet recognition using a lightweight, locally served classifier; 26 letters, 10 numbers and 36 everyday signs.
- Geometric checks for similar handshapes and basic motion detection for J and Z.
- Confidence threshold, hold-to-type, mirroring, landmark visibility, and speech settings.
- Live transcript with copy, speech, download, spacing, and deletion controls; speakers in practice, library, sign details and quizzes.
- Alphabet photo references and local demonstration videos.
- 36 everyday signs, search, saved signs, category-aware practice, quizzes and local progress tracking.
- Responsive navigation and a clearly labeled demo mode.
- Installable PWA with app icons, offline caching, and browser-specific install guidance.

## Important limitations

This is an experimental ASL **fingerspelling and everyday-sign** tool, not a full sign-language translator. It does not interpret ASL grammar, facial expressions, continuous sentences, or Indian Sign Language. J and Z require motion and are less reliable than static letters. The confidence score is a model/heuristic match score, not a calibrated accuracy guarantee. Use good lighting, a plain background, and keep one hand fully visible. For everyday signs, keep your face and signing hand visible; lower your hand between repeated signs.

No camera frames are uploaded or recorded. The Windows app stores settings, saved signs, progress, quiz drafts and quiz scores in a local SQLite database at `%APPDATA%\signbridge\signbridge.sqlite3`; the data stays on that PC and does not sync to the cloud. The website stores its progress and quizzes in the browser’s local storage. There is no account, sign-in or sign-out. All recognition models and learning media are served from the app.

## Third-party credits

- Hand tracking: [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe), Apache-2.0.
- ASL classifier weights: [Muhib Mehdi / ASL Recognition System](https://github.com/Muhib-Mehdi/ASL-Recognition-System), MIT. The original license is included at `public/models/LICENSE-ASL.txt`. Weights were converted from the provided Keras model to a compact JSON format for browser inference.
- Alphabet photo references: [Strong ASL](https://www.strongasl.com/american-sign-language-dictionary/alphabet). Photos are linked and attributed in each sign detail. The card thumbnails are background-removed derivatives for this prototype.
- Demonstration videos and everyday sign photos: [AISA School](https://www.aisa.solutions/asl/learn/alphabet), [StartASL](https://www.signasl.org/), [Handspeak](https://www.handspeak.com/) and [PocketSign](https://www.pocketsign.org/), with source links in sign details. Verify usage rights or replace with your own licensed media before a public commercial release.
- Font: Inter, SIL Open Font License.
- Camera preview illustration: AI-generated, clearly labeled as a demo preview.

## Project layout

- `src/main.jsx`: application and UI
- `src/classifier.js`: model inference and geometric checks
- `src/quiz.jsx`, `src/quizData.js`, `src/quizLocal.js`: quizzes and offline browser quiz storage
- `src/data.js`: sign descriptions and settings
- `src/styles.css`: responsive styling
- `public/models`: local model weights and MediaPipe model
- `public/wasm`: local MediaPipe runtime
- `public/signs`: learning photos, thumbnails, and videos
- `public/sw.js`: offline service worker
- `public/manifest.webmanifest`: PWA manifest
- `src/pwa.js`: install prompt and offline status handling
