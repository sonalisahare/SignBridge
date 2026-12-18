import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const directory=mkdtempSync(path.join(os.tmpdir(),'signbridge-ui-'));
const database=path.join(directory,'signbridge.sqlite3');
const port=await new Promise((resolve,reject)=>{const server=net.createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const value=server.address().port;server.close(()=>resolve(value));});});
const pythonPath=process.env.SIGNBRIDGE_PYTHON || (existsSync(path.join('.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python')) ? path.join('.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python') : process.platform==='win32'?'python':'python3');
const backend=spawn(pythonPath,['-B','-u','-m','signbridge','--http',String(port),'--db',database,'--models',path.resolve('public/models')],{cwd:process.cwd(),env:{...process.env,PYTHONPATH:path.resolve('python'),OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',TF_NUM_INTEROP_THREADS:'1',TF_NUM_INTRAOP_THREADS:'1'},stdio:['ignore','pipe','pipe']});
let logs=''; backend.stdout.on('data',chunk=>logs+=chunk); backend.stderr.on('data',chunk=>logs+=chunk);
async function api(body){const response=await fetch(`http://127.0.0.1:${port}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); return {status:response.status,body:await response.text()};}
for(let attempt=0;attempt<80;attempt++){try{const response=await api({method:'health'});if(response.status===200)break;}catch{} if(attempt===79)throw new Error(`Python test backend did not start: ${logs}`);await new Promise(resolve=>setTimeout(resolve,150));}
const browser=await chromium.launch({headless:true,executablePath:process.env.SIGNBRIDGE_CHROMIUM || chromium.executablePath(),args:['--no-sandbox']});
try {
  const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  await context.addInitScript(()=>{
    if(!sessionStorage.getItem('signbridge-ui-seeded')){
      localStorage.setItem('signbridge-learned',JSON.stringify(['B']));
      localStorage.setItem('signbridge-saved',JSON.stringify(['hello']));
      localStorage.setItem('signbridge-session','obsolete-token');
      sessionStorage.setItem('signbridge-ui-seeded','1');
    }
    window.signbridgeDesktop={isDesktop:true,platform:'win32',version:'2.0.5',diagnostics:()=>true,request:async(method,params={})=>{
      const response=await fetch('/api/python',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method,params})});
      const data=await response.json(); if(data.error) throw Object.assign(new Error(data.error.message),{code:data.error.code}); return data.result;
    }};
  });
  await context.route('**/api/python',async route=>{const response=await api(route.request().postDataJSON());await route.fulfill({status:response.status,contentType:'application/json',body:response.body});});
  const page=await context.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:5173',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>localStorage.getItem('signbridge-progress-migrated'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('signbridge-session')),null);
  assert.equal(await page.getByRole('button',{name:/sign in|sign out|create account|your account/i}).count(),0);
  await page.getByRole('button',{name:'Quiz',exact:true}).click();
  await page.getByRole('heading',{name:'Put your signs to the test.'}).waitFor();
  assert.equal(await page.getByRole('dialog').count(),0);
  await page.getByRole('button',{name:'Start quiz',exact:true}).click();
  await page.getByRole('heading',{name:'Sign language quiz'}).waitFor();
  await page.locator('.quiz-options .quiz-option>button:first-child').first().click();
  await page.getByRole('button',{name:'Save & exit'}).click();
  await page.getByRole('heading',{name:'Turn signs into words.'}).waitFor();
  await page.getByRole('button',{name:'Quiz',exact:true}).click();
  await page.getByRole('heading',{name:'Sign language quiz'}).waitFor();
  assert.equal(await page.locator('.quiz-options .quiz-option>button:first-child.selected').count(),1,'draft selection restored');
  await page.goto('http://127.0.0.1:5173/?view=quiz',{waitUntil:'networkidle'});
  await page.getByRole('heading',{name:'Sign language quiz'}).waitFor();
  assert.equal(await page.locator('.quiz-options .quiz-option>button:first-child.selected').count(),1,'draft selection restored after reload');
  for(let i=0;i<10;i++){
    await page.waitForFunction(i=>document.querySelector('.quiz-panel .count-pill')?.textContent.trim()===`${i+1} / 10`,i);
    if(await page.locator('.quiz-options .quiz-option>button:first-child.selected').count()===0) await page.locator('.quiz-options .quiz-option>button:first-child').first().click();
    if(i<9) await page.getByRole('button',{name:'Next question'}).click();
    else await page.getByRole('button',{name:'Finish quiz'}).click();
  }
  try { await page.getByRole('heading',{name:'Quiz complete!'}).waitFor({timeout:10000}); } catch(error) { console.error('QUIZ DEBUG',await page.locator('.quiz-panel').innerText(),await page.evaluate(()=>window.signbridgeDesktop.request('quiz.state')),await page.evaluate(()=>window.signbridgeDesktop.request('quiz.history')),errors); await page.screenshot({path:'.cache/quiz-debug.png'}); throw error; }
  await page.getByRole('button',{name:'Back to dashboard'}).click();
  await page.getByRole('button',{name:'Learn signs',exact:true}).click();
  await page.getByRole('tab',{name:'Numbers',exact:true}).click();
  assert.equal(await page.locator('.sign-card').count(),10);
  await page.getByRole('button',{name:'Learn Number 6',exact:true}).click();
  await page.getByRole('heading',{name:'Number 6'}).waitFor();
  await page.getByRole('button',{name:'Mark as learned'}).click();
  await page.getByRole('button',{name:'Close dialog'}).click();
  await page.getByRole('tab',{name:'Alphabet',exact:true}).click();
  await page.getByRole('textbox',{name:'Search signs'}).fill('hello');
  await page.getByRole('button',{name:'Learn Hello',exact:true}).waitFor();
  await page.getByRole('button',{name:'Learn Hello',exact:true}).click();
  await page.getByRole('heading',{name:'Hello',exact:true}).waitFor();
  await page.getByRole('button',{name:'Close dialog'}).click();
  await page.getByRole('button',{name:'My progress',exact:true}).click();
  await page.getByRole('heading',{name:'Look how far you’ve come.'}).waitFor();
  await page.waitForFunction(async()=>{const data=await window.signbridgeDesktop.request('progress.get');return data.learned?.includes('6') && data.learned?.includes('B');});
  await page.reload({waitUntil:'networkidle'});
  await page.getByRole('button',{name:'My progress',exact:true}).click();
  await page.getByRole('heading',{name:'Look how far you’ve come.'}).waitFor();
  const progress=await page.evaluate(()=>window.signbridgeDesktop.request('progress.get'));
  assert(progress.learned.includes('6') && progress.learned.includes('B'),'desktop and legacy browser progress persisted');
  assert(progress.saved.includes('hello'));
  assert.equal((await page.evaluate(()=>window.signbridgeDesktop.request('quiz.history'))).length,1);
  assert.deepEqual(errors,[]);
  await page.screenshot({path:'.cache/python-ui-test.png'});
  await context.close();

  const browserContext=await browser.newContext({viewport:{width:1200,height:900},serviceWorkers:'block'});
  let calls=0;
  await browserContext.route('**/api/python',route=>{calls++;return route.abort();});
  const web=await browserContext.newPage();
  await web.goto('http://127.0.0.1:5173/?view=quiz',{waitUntil:'networkidle'});
  await web.getByRole('button',{name:'Start quiz',exact:true}).click();
  await web.locator('.quiz-options .quiz-option>button:first-child').first().click();
  await web.getByRole('button',{name:'Save & exit'}).click();
  await web.goto('http://127.0.0.1:5173/?view=quiz',{waitUntil:'networkidle'});
  await web.getByRole('heading',{name:'Sign language quiz'}).waitFor();
  assert.equal(await web.locator('.quiz-options .quiz-option>button:first-child.selected').count(),1);
  assert.equal(calls,0,'browser quiz must not send progress to a shared backend');
  assert(await web.evaluate(()=>JSON.parse(localStorage.getItem('signbridge-quiz-draft')).questionIds.length===10));
  await browserContext.close();
  console.log('PASS: no-login desktop navigation, local migration, quiz draft/score, numbers, global search, reload persistence and browser-local offline quiz');
} finally {
  await browser.close(); backend.kill('SIGTERM');
  await new Promise(resolve=>{if(backend.exitCode!==null)resolve();else{backend.once('exit',resolve);setTimeout(resolve,3000).unref();}});
  rmSync(directory,{recursive:true,force:true,maxRetries:3,retryDelay:150});
}
