import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({headless:true,executablePath:process.env.SIGNBRIDGE_CHROMIUM || chromium.executablePath(),args:['--no-sandbox']});
const context = await browser.newContext({viewport:{width:1440,height:1000}});
await context.addInitScript(() => {
  window.__recognitionFrame = {handCount:0,detected:null,confidence:0,accepted:null};
  window.__cameraSettings = [];
  window.signbridgeDesktop = {isDesktop:true,platform:'win32',version:'2.0.5',diagnostics:()=>true,request:async(method,params={}) => {
    if (method === 'progress.get') return {};
    if (method === 'progress.save' || method === 'activity.record' || method === 'camera.stop') return {ok:true};
    if (method === 'camera.start') { window.__cameraSettings.push(params.settings); return {width:640,height:480}; }
    if (method === 'camera.frame') {
      window.__cameraSettings.push(params.settings);
      const frame = window.__recognitionFrame;
      return {category:params.settings.category,handCount:frame.handCount || 0,detected:frame.detected || null,confidence:frame.confidence || 0,accepted:frame.accepted || null,fps:15};
    }
    if (method === 'learning.search') return {signs:[]};
    return {};
  }};
});
const page = await context.newPage();
const errors=[]; page.on('pageerror',error=>errors.push(error.message));
try {
  await page.goto('http://127.0.0.1:5173',{waitUntil:'networkidle'});
  const category = page.getByRole('combobox',{name:'Recognition category'});
  assert.equal(await category.inputValue(),'alphabet');
  await page.getByRole('button',{name:'Start camera',exact:true}).click();
  await page.getByRole('button',{name:'Stop camera',exact:true}).waitFor();
  await category.selectOption('numbers');
  assert.equal(await page.getByRole('tab',{name:'Numbers',exact:true}).getAttribute('aria-selected'),'true');
  await page.waitForFunction(()=>window.__cameraSettings.at(-1)?.category==='numbers');
  await page.evaluate(()=>window.__recognitionFrame={handCount:1,detected:'6',confidence:92,accepted:'6'});
  await page.waitForFunction(()=>document.querySelector('.translation-output').textContent.includes('6'));
  await page.getByRole('tab',{name:'Everyday signs',exact:true}).click();
  assert.equal(await category.inputValue(),'everyday');
  await page.waitForFunction(()=>window.__cameraSettings.at(-1)?.category==='everyday');
  await page.evaluate(()=>window.__recognitionFrame={handCount:1,detected:'thank-you',confidence:90,accepted:'thank-you'});
  await page.waitForFunction(()=>document.querySelector('.translation-output').textContent.includes('6 Thank you'));
  await page.getByRole('button',{name:'Add Thank you',exact:true}).waitFor();
  await page.evaluate(()=>window.__recognitionFrame={handCount:1,detected:'love',confidence:94,accepted:'love'});
  await page.waitForFunction(()=>document.querySelector('.translation-output').textContent.includes('6 Thank you I love you'));
  await page.evaluate(()=>window.__recognitionFrame={handCount:1,detected:'hello',confidence:93,accepted:null});
  await page.getByRole('button',{name:'Add Hello',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.translation-output').textContent.includes('6 Thank you I love you Hello'));
  await category.selectOption('alphabet');
  await page.evaluate(()=>window.__recognitionFrame={handCount:1,detected:'A',confidence:97,accepted:'A'});
  await page.waitForFunction(()=>document.querySelector('.translation-output').textContent.includes('6 Thank you I love you Hello A'));
  const settings = await page.evaluate(()=>window.__cameraSettings);
  assert(settings.some(s=>s.category==='alphabet') && settings.some(s=>s.category==='numbers') && settings.some(s=>s.category==='everyday'));
  assert.deepEqual(errors,[]);
  console.log('PASS: live category selector and library sync, Windows camera routing, readable everyday labels, word spacing and alphabet preservation');
} finally { await browser.close(); }
