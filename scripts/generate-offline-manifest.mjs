import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const directory = path.join(root, 'dist');
const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name !== 'offline-assets.json' && entry.name !== 'sw.js') files.push('/' + path.relative(directory, full).split(path.sep).join('/'));
  }
}
if (fs.existsSync(directory)) {
  walk(directory);
  fs.writeFileSync(path.join(directory, 'offline-assets.json'), JSON.stringify({ version: '2.0.5', assets: files.sort() }, null, 2));
  console.log(`Offline manifest generated: ${files.length} files`);
}
