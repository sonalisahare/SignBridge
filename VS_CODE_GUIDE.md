# Signbridge: open and run in Visual Studio Code (Windows)

The project includes the **website** (React/Vite), the **Windows desktop app** (Electron), and a **Python engine** (local SQLite progress, quizzes and Windows camera recognition). The `.exe` is for users; to edit or run the code, extract the source ZIP and open the folder in VS Code.

## 1. Install the tools

1. Install **Visual Studio Code** and **Node.js LTS** (Node 20 or 22). The Node installer includes `npm`.
2. Install **Python 3.11** for Windows (64-bit). In the Python installer, select **Add python.exe to PATH**. Python 3.11 is required by the pinned recognition dependencies; do not substitute Python 3.13.
3. Close and reopen VS Code after installing these tools.
4. Extract `Signbridge-Source-v2.0.4.zip` to a simple folder such as `C:\Projects\Signbridge`. Extract the ZIP first; do not open it from inside Windows’ ZIP preview.
5. In VS Code select **File → Open Folder…** and choose the folder containing `package.json` (for example `C:\Projects\Signbridge`). If VS Code asks whether to trust the folder, select **Trust** only if it is your copy of the project.
6. Open **Terminal → New Terminal**. Select **PowerShell** if asked. All commands below run in this project folder.

Check the tools:

```powershell
node --version
npm --version
py -3.11 --version
```

If `py` is not found but `python --version` shows Python 3.11, use `python` instead of `py -3.11` in the next commands. If `npm` is blocked by a PowerShell execution policy, use `npm.cmd` instead of `npm` (for example `npm.cmd install`).

## 2. Install project dependencies (first time only)

```powershell
npm install
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r python\requirements.txt
```

Do not install the optional training dependencies unless you intend to train a model. No manual virtual-environment activation is needed; the project scripts find `.venv\Scripts\python.exe` automatically.

## 3. Run the website and quizzes

Keep **two terminals** open in VS Code. Use **Terminal → New Terminal** to create the second one; do not stop the first.

Terminal 1 (Python backend):

```powershell
npm run python
```

Terminal 2 (website):

```powershell
npm run dev
```

Open the URL Vite prints, usually **http://localhost:5173/**. Use the localhost URL, not a `file://` path. Vite proxies `/api/python` to the backend automatically. Keep both terminals running. Press **Ctrl+C** in each to stop them. If port 5173 is occupied, Vite prints another available port; open that exact URL.

If you only want to view the interface, `npm run dev` can run alone. The website stores progress and quizzes in the browser, so those work without the Python backend; Python-backed search falls back to the local sign library if the backend is unavailable. The website uses browser camera recognition; the Windows desktop app uses Python/OpenCV. Browser camera access requires localhost or HTTPS and permission in the browser.

## 4. Run the Electron Windows desktop app from VS Code

After the dependencies from step 2 are installed, run:

```powershell
npm run build
npm run electron
```

Run `npm run build` again after editing source files and before reopening Electron. The Electron development window loads `dist/` and starts its own Python process; **do not also run `npm run python` for this mode**. Close the Python and Vite development terminals first if you were running the website.

## 5. Build your own Windows executable (optional)

```powershell
npm run build:win
```

The default output is `downloads\Signbridge-Windows-x64-UPDATED.exe`, with a `.sha256` checksum alongside it. The script uses a bundled Python 3.11 runtime so your friends do not need to install Python. Building on Windows requires a working internet connection for the first download of packaging dependencies. The output is unsigned; Windows SmartScreen may warn. Only run a build you trust.

## 6. Where to edit

- `src/main.jsx`: application screens and navigation.
- `src/quiz.jsx`, `src/quizData.js`, `src/quizLocal.js`: quiz screens, questions and browser-local drafts/results.
- `src/classifier.js`: browser recognition.
- `src/data.js`: sign library data and settings.
- `src/styles.css`: styling.
- `electron/main.cjs`, `electron/python.cjs`, `electron/preload.cjs`: Windows desktop shell and Python bridge.
- `python/signbridge/__main__.py`: Python API entry point.
- `python/signbridge/database.py`: SQLite progress, quiz drafts and results; no accounts or sessions.
- `python/signbridge/recognition.py` and `classifier.py`: Windows camera recognition.
- `public/models`, `public/signs`, `public/wasm`: bundled models and assets. Keep these folders with the source.
- `scripts/`: build, packaging and test scripts.

## Local progress and troubleshooting

- There is **no sign-in, sign-out, account or cloud sync**. Progress is free to use and stays on the PC. The Windows app automatically copies older local progress and quiz results when available; if several old local profiles existed, progress is combined, the latest active draft is resumed, and other drafts are archived locally. Browser progress is stored separately in that browser profile.
- The Windows executable stores its database at `%APPDATA%\signbridge\signbridge.sqlite3` (open `%APPDATA%` in File Explorer). Do not delete it if you want to keep progress. The Python development backend uses `.cache\dev.sqlite3` in the project folder.
- If you see a Python/NumPy startup error in an older executable, download the latest v2.0.4 build. The packaged app uses its own isolated Python; you should not need to install Python or NumPy on the friend’s laptop to run the executable. Recognition models are read through Python to support Windows paths containing spaces or non-English characters.
- If the desktop engine still fails, look for `%APPDATA%\signbridge\signbridge-python.log` (it contains engine diagnostics, not personal account data). You can also click **Desktop app** in the top bar, then **Open Python diagnostics**.
- For browser camera problems, check camera permission in the browser and Windows **Settings → Privacy & security → Camera**. Close other apps that might be using the camera.

## Optional tests

Run the Python tests directly. Start the website (`npm run dev`) before running the optional browser UI tests:

```powershell
node scripts/test-python-stdio.mjs
.\.venv\Scripts\python.exe scripts/test-python-startup.py
node scripts/test-recognition.mjs
```

For the optional browser UI tests, install Playwright’s Chromium once with `npx playwright install chromium`, then run `node scripts/test-recognition-ui.mjs` and `node scripts/test-python-integration.mjs`. The integration script starts its own isolated Python backend. These scripts use the default Playwright browser path; set `SIGNBRIDGE_CHROMIUM` only if you want to use another Chromium executable.
