import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { classify, wordMotionPoint } from '../src/classifier.js';

const base = [0.42, 0.50, 0.58, 0.66];
const tips = [8, 12, 16, 20];
const point = (x, y) => ({ x, y, z: 0 });

function hand({ extended = [false,false,false,false], thumb = [0.56,0.62], dx = 0, dy = 0, angle = 0, zero = false } = {}) {
  const lm = Array.from({length:21}, () => point(0,0));
  lm[0] = point(0.50,0.78);
  lm[1] = point(0.38,0.72); lm[2] = point(0.32,0.68); lm[3] = point((0.32+thumb[0])/2,(0.68+thumb[1])/2); lm[4] = point(...thumb);
  base.forEach((x, i) => {
    const start = 5 + i*4, tipY = [0.20,0.15,0.18,0.26][i];
    lm[start] = point(x,0.58);
    lm[start+1] = point(x,extended[i] ? 0.43 : 0.48);
    lm[start+2] = point(x,extended[i] ? 0.30 : 0.58);
    lm[start+3] = point(zero && i===0 ? 0.30 : x,extended[i] ? tipY : zero && i===0 ? 0.53 : 0.64);
  });
  const radians = angle*Math.PI/180, cos=Math.cos(radians), sin=Math.sin(radians);
  return lm.map(p => {
    const x=p.x-0.50, y=p.y-0.68;
    return point(0.50+x*cos-y*sin+dx,0.68+x*sin+y*cos+dy);
  });
}

const numbers = {};
const patterns = {
  '0': {extended:[false,false,false,false],thumb:[0.20,0.53],zero:true},
  '1': {extended:[true,false,false,false],thumb:[0.52,0.62]},
  '2': {extended:[true,true,false,false],thumb:[0.58,0.62]},
  '3': {extended:[true,true,false,false],thumb:[0.18,0.55]},
  '4': {extended:[true,true,true,true],thumb:[0.60,0.62]},
  '5': {extended:[true,true,true,true],thumb:[0.18,0.55]},
  '6': {extended:[true,true,true,false],thumb:[0.66,0.64]},
  '7': {extended:[true,true,false,true],thumb:[0.58,0.64]},
  '8': {extended:[true,false,true,true],thumb:[0.50,0.64]},
  '9': {extended:[false,true,true,true],thumb:[0.42,0.64]},
};
for (const [name, options] of Object.entries(patterns)) numbers[name] = {landmarks:hand(options)};

function sequence(options, points) {
  return points.map(([dx,dy,thumb],i) => wordMotionPoint(hand({...options,dx,dy,thumb:thumb || options.thumb}),i*100));
}
const everyday = {
  'hello': {landmarks:hand({extended:[true,true,true,true],thumb:[0.34,0.58],dx:-0.20,dy:-0.23})},
  'thank-you': {landmarks:hand({extended:[true,true,true,true],thumb:[0.34,0.58],dx:-0.05,dy:-0.08})},
  'yes': {landmarks:hand({extended:[false,false,false,false],thumb:[0.45,0.62],dx:-0.18,dy:-0.08})},
  'no': {landmarks:hand({extended:[true,true,false,false],thumb:[0.46,0.22],dx:-0.18,dy:-0.08})},
  'love': {landmarks:hand({extended:[true,false,false,true],thumb:[0.18,0.55],dx:-0.18,dy:-0.08})},
  'please': {landmarks:hand({extended:[true,true,true,true],thumb:[0.34,0.58],dx:0,dy:-0.03,angle:90})},
};
everyday.hello.motion = sequence({extended:[true,true,true,true],thumb:[0.34,0.58]}, [[-0.12,-0.23],[-0.14,-0.23],[-0.16,-0.23],[-0.18,-0.23],[-0.20,-0.23],[-0.22,-0.23],[-0.24,-0.23],[-0.26,-0.23]]);
everyday['thank-you'].motion = sequence({extended:[true,true,true,true],thumb:[0.34,0.58]}, [[-0.05,-0.12],[-0.05,-0.11],[-0.05,-0.10],[-0.05,-0.09],[-0.05,-0.08],[-0.05,-0.06],[-0.05,-0.04],[-0.05,-0.02]]);
everyday.yes.motion = sequence({extended:[false,false,false,false],thumb:[0.45,0.62]}, [[-0.18,-0.08],[-0.18,-0.06],[-0.18,-0.09],[-0.18,-0.06],[-0.18,-0.09],[-0.18,-0.06],[-0.18,-0.09],[-0.18,-0.06]]);
everyday.no.motion = sequence({extended:[true,true,false,false],thumb:[0.46,0.22]}, [[-0.18,-0.08,[0.46,0.22]],[-0.18,-0.08,[0.32,0.55]],[-0.18,-0.08,[0.46,0.22]],[-0.18,-0.08,[0.32,0.55]],[-0.18,-0.08,[0.46,0.22]],[-0.18,-0.08,[0.32,0.55]],[-0.18,-0.08,[0.46,0.22]],[-0.18,-0.08,[0.32,0.55]]]);
everyday.please.motion = sequence({extended:[true,true,true,true],thumb:[0.34,0.58],angle:90}, [[0,-0.03],[0.02,-0.02],[0.04,-0.03],[0.02,-0.04],[0,-0.03],[-0.02,-0.02],[-0.04,-0.03],[-0.02,-0.04]]);

const fixtures = {numbers, everyday};
for (const [category, items] of Object.entries(fixtures)) {
  for (const [name,item] of Object.entries(items)) {
    const prediction = classify(item.landmarks,640,480,category,item.motion || []);
    assert.equal(prediction?.letter,name,`${category} ${name}: ${JSON.stringify(prediction)}`);
    assert.ok(prediction.score >= 0.7);
    const mirrored = item.landmarks.map(p=>({...p,x:1-p.x}));
    assert.equal(classify(mirrored,640,480,category,item.motion || [])?.letter,name,`mirrored ${category} ${name}`);
    if (category === 'numbers') {
      const rotated = item.landmarks.map(p=>{const x=p.x-.5,y=p.y-.68,c=Math.cos(.3),s=Math.sin(.3);return {...p,x:.5+x*c-y*s,y:.68+x*s+y*c};});
      assert.equal(classify(rotated,640,480,category)?.letter,name,`rotated number ${name}`);
    }
  }
}
assert.equal(classify([],640,480,'numbers'),null);
assert.equal(classify([],640,480,'everyday'),null);

const pythonPath=process.env.SIGNBRIDGE_PYTHON || path.join('.venv',process.platform==='win32'?'Scripts':'bin',process.platform==='win32'?'python.exe':'python');
const python = spawnSync(pythonPath,['scripts/test-recognition.py'],{cwd:process.cwd(),input:JSON.stringify(fixtures),encoding:'utf8',env:{...process.env,PYTHONPATH:path.resolve('python'),OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',TF_NUM_INTEROP_THREADS:'1',TF_NUM_INTRAOP_THREADS:'1'},maxBuffer:20*1024*1024,timeout:240000});
if (python.status !== 0) { console.error(python.stdout); console.error(python.stderr); process.exit(python.status || 1); }
const result = JSON.parse(python.stdout.trim().split('\n').at(-1));
assert.deepEqual(Object.keys(result.fixtures.numbers),Object.keys(numbers));
assert.deepEqual(Object.keys(result.fixtures.everyday),Object.keys(everyday));
for (const [name,photo] of Object.entries(result.photos)) assert.equal(classify(photo.landmarks,640,480,'everyday')?.letter,name,`browser photo ${name}`);
for (const [name,video] of Object.entries(result.videos)) {
  for (const frame of video.predictions) assert.equal(classify(frame.landmarks,640,480,'everyday',frame.motion)?.letter,frame.letter,`browser/Python video parity ${name} ${frame.index}`);
  console.log(`PASS video ${name}: ${video.correct} correct frames, ${JSON.stringify(video.counts)}, best ${video.best}`);
}
for (const [name,proxy] of Object.entries(result.proxies)) assert.equal(classify(proxy.landmarks,640,480,'numbers')?.letter,name,`browser proxy ${name}`);
assert.deepEqual(result.frames,{everyday:'love',numbers:'4',alphabet:'A'});
console.log('PASS: 10 numbers (normal, mirrored, rotated), 6 everyday signs (normal and mirrored), browser/Python parity, 6 reference videos, 5 real number proxies, alphabet regressions, camera frame routing and API routing');
