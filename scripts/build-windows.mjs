import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const prepare = spawnSync(python, ['scripts/prepare_python_runtime.py'], { stdio: 'inherit' });
if (prepare.status !== 0) process.exit(prepare.status || 1);
const builder = path.resolve('node_modules/electron-builder/cli.js');
const result = spawnSync(process.execPath, [builder, '--win', 'portable', '--x64'], {
  stdio: 'inherit', env: { ...process.env, ELECTRON_BUILDER_COMPRESSION_LEVEL: '5' },
});
if (result.status !== 0) process.exit(result.status || 1);
const input = '.cache/electron-build-fixed/Signbridge.exe';
const output = process.env.SIGNBRIDGE_OUTPUT || 'downloads/Signbridge-Windows-x64-UPDATED.exe';
mkdirSync(path.dirname(output), { recursive: true });
copyFileSync(input, output);
const hash = createHash('sha256').update(readFileSync(output)).digest('hex');
writeFileSync(`${output}.sha256`, `${hash}  ${output}\n`);
console.log(`Portable Windows build: ${output}`);
console.log(`SHA256: ${hash}`);
