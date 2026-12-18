const { app, BrowserWindow, protocol, session, Menu, shell, ipcMain } = require('electron');
const PythonBridge = require('./python.cjs');
const path = require('node:path');
const fs = require('node:fs');

const SCHEME = 'signbridge';
const APP_ROOT = path.resolve(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.mp4': 'video/mp4', '.task': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8' };

protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

let mainWindow = null;
let python = null;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
  app.whenReady().then(() => {
    app.setAppUserModelId('com.signbridge.app');
    python = new PythonBridge(app);
    ipcMain.handle('python:request', (_event, method, params) => python.request(method, params));
    ipcMain.handle('python:diagnostics', () => python.diagnostics());
    protocol.handle(SCHEME, async request => {
      try {
        const url = new URL(request.url);
        if (url.hostname !== 'app') return new Response('Not found', { status: 404 });
        let pathname = decodeURIComponent(url.pathname || '/');
        if (pathname === '/' || pathname.endsWith('/')) pathname += 'index.html';
        const file = path.resolve(APP_ROOT, '.' + pathname);
        if (file !== APP_ROOT && !file.startsWith(APP_ROOT + path.sep)) return new Response('Forbidden', { status: 403 });
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return new Response('Not found', { status: 404 });
        const data = fs.readFileSync(file);
        const headers = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': String(data.length) };
        const range = request.headers.get('range');
        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (match) {
            const start = match[1] ? Number(match[1]) : Math.max(0, data.length - Number(match[2]));
            const end = match[1] && match[2] ? Math.min(Number(match[2]), data.length - 1) : data.length - 1;
            if (start >= data.length) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${data.length}` } });
            return new Response(data.subarray(start, end + 1), { status: 206, headers: { ...headers, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${data.length}` } });
          }
        }
        return new Response(data, { status: 200, headers });
      } catch (error) { return new Response(String(error), { status: 500 }); }
    });

    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
      if (permission === 'media') return callback(!details?.mediaTypes || details.mediaTypes.includes('video'));
      callback(['clipboard-read', 'clipboard-sanitized-write'].includes(permission));
    });
    session.defaultSession.setPermissionCheckHandler((_contents, permission, _origin, details) => {
      if (permission === 'media') return !details?.mediaTypes || details.mediaTypes.includes('video');
      return ['clipboard-read', 'clipboard-sanitized-write'].includes(permission);
    });

    Menu.setApplicationMenu(null);
    mainWindow = new BrowserWindow({
      width: 1440, height: 1000, minWidth: 390, minHeight: 650,
      title: 'Signbridge', backgroundColor: '#101214', autoHideMenuBar: true,
      icon: path.join(APP_ROOT, 'icons', 'icon-512.png'),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.cjs') }
    });
    mainWindow.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
    mainWindow.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(`${SCHEME}://`)) { event.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
    mainWindow.on('closed', () => { mainWindow = null; });
    mainWindow.loadURL(`${SCHEME}://app/index.html`);
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => python?.close());
}
