import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const windows = path.join(root, '.venv', 'Scripts', 'python.exe');
const unix = path.join(root, '.venv', 'bin', 'python');
const executable = process.env.SIGNBRIDGE_PYTHON || (existsSync(process.platform === 'win32' ? windows : unix) ? (process.platform === 'win32' ? windows : unix) : existsSync(windows) ? windows : existsSync(unix) ? unix : process.platform === 'win32' ? 'python' : 'python3');
const defaults = ['-m', 'signbridge', '--http', '8765', '--db', path.join(root, '.cache', 'dev.sqlite3'), '--models', path.join(root, 'public', 'models')];
const args = ['-B', '-u', ...(process.argv.length > 2 ? ['-m', 'signbridge', ...process.argv.slice(2)] : defaults)];
const child = spawn(executable, args, {cwd:root, env:{...process.env,PYTHONPATH:path.join(root,'python'),PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1'},stdio:'inherit',windowsHide:true});
child.on('error',error=>{console.error(`Could not start Python (${executable}). Install Python 3.11 and run: python -m venv .venv`,error.message);process.exitCode=1;});
child.on('exit',(code,signal)=>{process.exitCode=code ?? (signal?1:0);});
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>child.kill(signal));
