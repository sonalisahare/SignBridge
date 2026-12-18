import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { classify, selectHand, wordMotionPoint } from '../src/classifier.js';
import { everyday } from '../src/data.js';

const fixtures=JSON.parse(readFileSync('scripts/recognition-reference-fixtures.json','utf8'));
assert.equal(Object.keys(fixtures).length,36); assert.equal(everyday.length,36);
assert.deepEqual(Object.keys(fixtures).sort(),everyday.map(s=>s.letter).sort());
const pythonPath=process.env.SIGNBRIDGE_PYTHON || (existsSync(path.join('.venv','bin/python'))?path.join('.venv','bin/python'):process.platform==='win32'?'python':'python3');
const python=spawnSync(pythonPath,['scripts/test-recognition-all.py',...(process.env.SIGNBRIDGE_MEDIA==='0'?[]:['--media'])],{cwd:process.cwd(),encoding:'utf8',env:{...process.env,PYTHONPATH:path.resolve('python'),OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',TF_NUM_INTEROP_THREADS:'1',TF_NUM_INTRAOP_THREADS:'1'},maxBuffer:20*1024*1024,timeout:240000});
if(python.status!==0){console.error(python.stdout);console.error(python.stderr);process.exit(python.status||1);}
const result=JSON.parse(python.stdout.trim().split('\n').at(-1));
function evaluate(entries,window,mirrored=false){
 const [a,b]=window; let motion=[]; const predictions=[];
 for(const e of entries){
  let hands=e.hands,face=e.face;
  if(mirrored){hands=hands.map(h=>h.map(p=>({...p,x:1-p.x})));if(face)face={...face,x:1-face.x};}
  const lm=selectHand(hands,'everyday');if(!lm)continue;
  const point=wordMotionPoint(lm,e.t*1000,face,hands);if(point){motion.push(point);motion=motion.filter(q=>point.time-q.time<1500);}
  const prediction=classify(lm,640,480,'everyday',motion,{face,hands});
  if(a<=e.t&&e.t<=b)predictions.push({t:e.t,letter:prediction?.letter??null,score:prediction?.score??0});
 }
 return predictions;
}
let correct=0,total=0;
for(const [slug,fixture] of Object.entries(fixtures)){
 const normal=evaluate(fixture.frames,fixture.window),mirrored=evaluate(fixture.frames,fixture.window,true);
 assert.deepEqual(normal,result.fixtures[slug].predictions,`JS/Python parity: ${slug}`);
 assert.deepEqual(mirrored,result.fixtures[slug].mirrored,`mirrored JS/Python parity: ${slug}`);
 const count=normal.filter(p=>p.letter===slug).length;correct+=count;total+=normal.length;
 assert(count>=4,`${slug}: ${count}`);
 console.log(`PASS ${slug}: ${count}/${normal.length} (${result.media?.[slug] ? `video ${result.media[slug].correct}/${result.media[slug].frames}` : 'fixtures'}), mirrored`);
}
console.log(`PASS: ${Object.keys(fixtures).length} everyday signs, ${correct}/${total} fixture frames; browser/Python parity and mirrored recognition${result.media?', real video extraction':''}`);
