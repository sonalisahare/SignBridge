import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

function publicFiles(dir, prefix = '') {
  const files = [];
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) files.push(...publicFiles(path.join(dir, entry.name), relative));
    else if (!['sw.js', 'offline-assets.json'].includes(entry.name)) files.push(relative);
  }
  return files;
}

function offlineManifest() {
  return {
    name: 'signbridge-offline-manifest',
    configureServer(server) {
      server.middlewares.use('/offline-assets.json', (_request, response) => {
        const root = server.config.root;
        const assets = publicFiles(path.join(root, 'public'));
        assets.push('/src/main.jsx', '/src/data.js', '/src/classifier.js', '/src/speech.js', '/src/pythonBridge.js', '/src/quiz.jsx', '/src/quizData.js', '/src/quizLocal.js', '/src/pwa.js', '/src/styles.css', '/@vite/client', '/@react-refresh');
        const deps = path.join(root, 'node_modules/.vite/deps');
        if (fs.existsSync(deps)) for (const file of fs.readdirSync(deps)) if (file.endsWith('.js')) assets.push(`/node_modules/.vite/deps/${file}`);
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ version: 'dev', assets: [...new Set(assets)] }));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), offlineManifest()],
  server: { host: '0.0.0.0', port: 5173, allowedHosts: true, watch: { ignored: ['**/.cache/**','**/.venv/**','**/downloads/**','**/python/**','**/uploads/**'] }, proxy: { '/api/python': { target: 'http://127.0.0.1:8765', changeOrigin: true } } },
  preview: { host: '0.0.0.0', port: 5173, allowedHosts: true },
});
