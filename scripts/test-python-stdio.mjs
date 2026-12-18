import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require=createRequire(import.meta.url); const PythonBridge=require('../electron/python.cjs');
const dir=mkdtempSync(path.join(os.tmpdir(),'signbridge-stdio-'));
const bridge=new PythonBridge({isPackaged:false,getPath:()=>dir});
try {
  assert.deepEqual(bridge.args(['-m','signbridge']),['-u','-m','signbridge']);
  const isolated = Object.create(PythonBridge.prototype); isolated.isPackaged=true;
  assert.deepEqual(isolated.args(['-m','signbridge']),['-I','-B','-u','-m','signbridge']);
  assert.equal((await bridge.request('health')).engine,'python');
  assert.equal((await bridge.request('health')).version,'2.0.5');
  assert.equal((await bridge.request('learning.search',{query:'hello'})).signs[0].letter,'hello');
  assert.equal((await bridge.request('progress.get')).learned,undefined);
  await bridge.request('progress.save',{data:{learned:['A','6'],saved:['hello']}});
  assert.deepEqual((await bridge.request('progress.get')).learned,['A','6']);
  const quiz=await bridge.request('quiz.start'); assert.equal(quiz.total,10);
  await bridge.request('quiz.answer',{questionId:quiz.question.id,option:0,move:false});
  assert.equal((await bridge.request('quiz.state')).answers[quiz.question.id],0);
  await assert.rejects(bridge.request('auth.login',{email:'unused@example.com'}),/Unknown method/);
  console.log('PASS: Electron stdio, no-token search/progress, SQLite and quiz draft; old authentication routes removed');
} finally { bridge.close(); rmSync(dir,{recursive:true,force:true}); }
