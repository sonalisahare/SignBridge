const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const readline = require('node:readline');

function pythonExecutable(root) {
  if (process.env.SIGNBRIDGE_PYTHON) return process.env.SIGNBRIDGE_PYTHON;
  const windows = path.join(root, '.venv', 'Scripts', 'python.exe');
  const unix = path.join(root, '.venv', 'bin', 'python');
  if (process.platform === 'win32' && fs.existsSync(windows)) return windows;
  if (fs.existsSync(unix)) return unix;
  if (fs.existsSync(windows)) return windows;
  return process.platform === 'win32' ? 'python' : 'python3';
}

class PythonBridge {
  constructor(app) {
    this.app=app; this.child=null; this.pending=new Map(); this.id=0; this.stderr=[];
    this.isPackaged=app.isPackaged;
    this.root=this.isPackaged?path.join(process.resourcesPath,'python'):path.join(__dirname,'..','python');
    this.runtime=this.isPackaged?path.join(this.root,'runtime'):null;
    this.appDir=this.isPackaged?path.join(this.root,'app'):this.root;
    this.modelDir=this.isPackaged?path.join(this.root,'models'):path.join(__dirname,'..','public','models');
    const userData=app.getPath('userData');
    this.db=path.join(userData,'signbridge.sqlite3');
    this.logPath=path.join(userData,'signbridge-python.log');
  }
  executable() {
    if (this.runtime) return path.join(this.runtime,'python.exe');
    return pythonExecutable(path.join(__dirname,'..'));
  }
  env() {
    const env={...process.env,PYTHONUNBUFFERED:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONIOENCODING:'utf-8',SIGNBRIDGE_DB:this.db,SIGNBRIDGE_MODELS:this.modelDir};
    if (this.runtime) {
      env.PYTHONHOME=this.runtime; env.PYTHONPATH=this.appDir;
      env.TCL_LIBRARY=path.join(this.runtime,'tcl','tcl8.6'); env.TK_LIBRARY=path.join(this.runtime,'tcl','tk8.6');
      const dllPaths=[this.runtime,path.join(this.runtime,'DLLs'),path.join(this.runtime,'Lib','site-packages'),path.join(this.runtime,'Lib','site-packages','numpy.libs'),path.join(this.runtime,'Lib','site-packages','mediapipe','python'),path.join(this.runtime,'Lib','site-packages','ai_edge_litert')];
      env.PATH=[...dllPaths,env.PATH||''].join(path.delimiter);
    } else env.PYTHONPATH=this.appDir;
    return env;
  }
  args(extra=[]) {
    // Isolated mode ignores machine-wide PYTHONHOME/PYTHONPATH and user site packages.
    // The bundled python311._pth supplies the application and site-packages paths.
    return [...(this.isPackaged?['-I','-B']:[]),'-u',...extra];
  }
  log(message) {
    try { fs.mkdirSync(path.dirname(this.logPath),{recursive:true}); fs.appendFileSync(this.logPath,`[${new Date().toISOString()}] ${message}\n`); } catch {}
  }
  fail(error) {
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
    this.pending.clear();
  }
  start() {
    if (this.child && this.child.exitCode===null) return;
    this.stderr=[];
    this.child=spawn(this.executable(),this.args(['-m','signbridge','--stdio','--db',this.db,'--models',this.modelDir]),{cwd:this.appDir,env:this.env(),windowsHide:true,stdio:['pipe','pipe','pipe']});
    const child=this.child;
    readline.createInterface({input:child.stdout}).on('line',line=>{try{const data=JSON.parse(line);const p=this.pending.get(data.id);if(p){clearTimeout(p.timer);this.pending.delete(data.id);data.error?p.reject(Object.assign(new Error(data.error.message),{code:data.error.code})):p.resolve(data.result);}}catch{}});
    child.stderr.on('data',chunk=>{const line=chunk.toString();this.stderr.push(line);if(this.stderr.length>20)this.stderr.shift();if(process.env.SIGNBRIDGE_DEBUG)console.error(line);this.log(line.trimEnd());});
    child.stdin.on('error',error=>{if(error.code!=='EPIPE')this.log(String(error));});
    child.on('exit',(code,signal)=>{
      if(this.child!==child)return;
      const details=this.stderr.slice(-2).join(' ').trim();
      this.log(`Python engine exited (${code??signal}). ${details}`);
      const message=process.env.SIGNBRIDGE_DEBUG && details ? `Python engine stopped (${code??signal}). ${details}` : 'Signbridge could not start its local engine. Close and reopen the app. If it continues, open Desktop app → Open Python diagnostics.';
      this.fail(Object.assign(new Error(message),{code:'ENGINE_UNAVAILABLE'})); this.child=null;
    });
    child.on('error',error=>{if(this.child!==child)return;this.log(String(error));this.fail(Object.assign(new Error('Signbridge could not start its local engine. Close and reopen the app. If it continues, open Desktop app → Open Python diagnostics.'),{code:'ENGINE_UNAVAILABLE'}));this.child=null;});
  }
  request(method,params={}) {
    this.start(); const id=++this.id;
    return new Promise((resolve,reject)=>{
      const timeout=method.startsWith('camera.') || method.startsWith('recognition.') || method==='health'?30000:15000;
      const timer=setTimeout(()=>{this.pending.delete(id);reject(Object.assign(new Error('The local engine is taking longer than expected. Please try again.'),{code:'ENGINE_UNAVAILABLE'}));},timeout);
      this.pending.set(id,{resolve,reject,timer});
      this.child.stdin.write(JSON.stringify({id,method,params})+'\n');
    });
  }
  diagnostics() {
    const child=spawn(this.executable(),this.args(['-m','signbridge','--diagnostics','--db',this.db,'--models',this.modelDir]),{cwd:this.appDir,env:this.env(),windowsHide:true,stdio:'ignore'}); child.on('error',error=>this.log(String(error))); child.unref(); return true;
  }
  close() { if(this.child){this.child.stdin.end();this.child.kill();this.child=null;} }
}
module.exports=PythonBridge;
