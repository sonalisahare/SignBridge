# Signbridge Python engine

Python 3.11 is the primary application logic for the Windows build. The existing React/HTML interface is retained unchanged as a presentation layer, while Electron hosts it and communicates with Python over local stdio (no web server is required in the executable).

## Runtime

- OpenCV: native webcam capture and frame preprocessing.
- MediaPipe Tasks: 21-point hand landmark tracking using the bundled `hand_landmarker.task`.
- TensorFlow/Keras: model architecture and training pipeline; TensorFlow Lite/LiteRT runs the bundled classifier in the executable.
- NumPy: landmark normalization and numerical fallback.
- Pillow: local image processing support.
- SQLite: device-only progress, signs, quiz questions, attempts and drafts. No accounts or authentication.
- pyttsx3: local Windows speech output (SAPI).
- CustomTkinter: native Python diagnostics window; the main interface remains the existing design.
- Pandas and scikit-learn: dataset loading, splitting and evaluation in the training script.

## Run the development engine

```sh
python -m venv .venv
.venv/bin/python -m pip install -r python/requirements.txt
PYTHONPATH=python .venv/bin/python -m signbridge --http 8765 --db .cache/dev.sqlite3 --models public/models
```

The Vite dev server proxies `/api/python` to `127.0.0.1:8765`. The desktop executable uses stdio, not HTTP.

## Train your own model

No dataset was attached to the synopsis. The app uses the existing MIT-licensed baseline model; no accuracy claim is made for your own dataset. Provide a CSV with 42 normalized landmark feature columns plus a `label` column (A–Z), then run:

```sh
.venv/bin/python -m pip install -r python/requirements-training.txt
PYTHONPATH=python .venv/bin/python -m signbridge.train dataset.csv --epochs 40 --out python/models
```

The script splits data with scikit-learn, trains TensorFlow/Keras, writes a Keras model, a TensorFlow Lite model and a JSON evaluation report. It does not upload data.

## Device-only progress and privacy

No sign-in, password, token or account is required. Quiz drafts, scores, activity, settings and progress are stored only on the current PC. Older local databases are migrated automatically; previous account credentials are removed after progress is copied. Camera frames are processed locally and are never uploaded or stored. The Windows database is stored in Electron's user-data directory, not in the temporary portable extraction directory.
