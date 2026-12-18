import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { alphabet,numbers,everyday } from '../src/data.js';
const browser=await chromium.launch({headless:true,executablePath:process.env.SIGNBRIDGE_CHROMIUM||chromium.executablePath(),args:['--no-sandbox']});
const stub=()=>{
 window.__speech=[]; window.__frame={handCount:0,detected:null,confidence:0,accepted:null}; window.__native=[];
 window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
 Object.defineProperty(window,'speechSynthesis',{value:{paused:false,cancel(){},resume(){},getVoices(){return [{localService:true,lang:'en-US',name:'Test voice'}];},speak(utterance){window.__speech.push(utterance.text);setTimeout(()=>utterance.onstart?.(),0);setTimeout(()=>utterance.onend?.(),5);}},configurable:true});
};
const native=()=>{
 window.signbridgeDesktop={isDesktop:true,platform:'win32',version:'2.0.5',diagnostics:()=>true,request:async(method,params={})=>{
  if(method==='speech.say'){window.__native.push(params);return {ok:true,engine:'native',text:params.text};}
  if(method==='progress.get')return {};
  if(method==='progress.save'||method==='activity.record'||method==='camera.stop')return {ok:true};
  if(method==='camera.start')return {width:640,height:480};
  if(method==='camera.frame')return {...window.__frame,category:params.settings.category,fps:15};
  if(method==='learning.search')return {signs:[]};if(method.startsWith('quiz.'))return (await import('/src/quizLocal.js')).localQuiz(method,params);return {};
 }};
};
const waitSpeech=(page,key,text)=>page.waitForFunction(({key,text})=>window[key].some(value=>(typeof value==='string'?value:value.text)===text),{key,text});
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}); await context.addInitScript(stub); await context.addInitScript(native);
 const page=await context.newPage(); const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5173',{waitUntil:'networkidle'});
 assert.equal(await page.getByRole('button',{name:/sign in|sign out|create account/i}).count(),0);
 assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(16, 18, 20)');
 await page.screenshot({path:'.cache/signbridge-v205-translator.png',fullPage:true});
 await page.getByRole('button',{name:'Learn signs',exact:true}).click();
 assert.equal(await page.locator('.sign-card').count(),alphabet.length);
 await page.getByRole('button',{name:'Hear Letter A',exact:true}).click(); await waitSpeech(page,'__native','A');
 await page.getByRole('tab',{name:'Numbers',exact:true}).click();assert.equal(await page.locator('.sign-card').count(),numbers.length);
 await page.getByRole('button',{name:'Hear Number 6',exact:true}).click(); await waitSpeech(page,'__native','six');
 await page.getByRole('button',{name:'Learn Number 6',exact:true}).click();await page.getByRole('button',{name:'Hear sign',exact:true}).click();await page.getByRole('button',{name:'Mark as learned'}).click();await page.getByRole('button',{name:'Close dialog'}).click();
 await page.getByRole('tab',{name:'Everyday signs',exact:true}).click();assert.equal(await page.locator('.sign-card').count(),everyday.length);
 await page.getByRole('button',{name:'Hear Shh',exact:true}).click();await waitSpeech(page,'__native','shush');
 await page.getByRole('button',{name:'Learn Sorry',exact:true}).click();await page.getByRole('button',{name:'Video',exact:true}).click();await page.waitForFunction(()=>{const video=document.querySelector('.sign-media-stage video');return video?.readyState>=1;});await page.getByRole('button',{name:'Hear sign',exact:true}).click();await waitSpeech(page,'__native','Sorry');await page.getByRole('button',{name:'Close dialog'}).click();
 await page.screenshot({path:'.cache/signbridge-v205-library.png',fullPage:true});
 await page.getByRole('button',{name:'Practice',exact:true}).click();await page.getByRole('button',{name:'Numbers',exact:true}).click();await page.getByRole('button',{name:'Hear practice sign'}).click();await waitSpeech(page,'__native','zero');
 await page.getByRole('button',{name:'Everyday signs',exact:true}).click();await page.getByRole('button',{name:'Hear practice sign'}).click();await waitSpeech(page,'__native','Hello');
 await page.getByRole('button',{name:'Start camera',exact:true}).click();await page.getByRole('button',{name:'Stop camera',exact:true}).waitFor();
 await page.evaluate(()=>window.__frame={handCount:1,detected:'thank-you',confidence:90,accepted:'thank-you'});await page.waitForFunction(()=>document.querySelector('.translation-output').textContent.includes('Thank you'));await waitSpeech(page,'__native','Thank you');
 await page.getByRole('button',{name:'Speak translation'}).click();await page.getByRole('button',{name:'Stop camera',exact:true}).click();
 await page.getByRole('button',{name:'Quiz',exact:true}).click();await page.getByRole('button',{name:'Start quiz',exact:true}).click();await page.getByRole('button',{name:'Hear quiz question'}).click();await page.waitForFunction(()=>window.__native.some(x=>x.text.includes('Options:')));
 await page.getByRole('button',{name:'Hear option A'}).click();await page.locator('.quiz-option>button:first-child').first().click();await page.getByRole('button',{name:'Hear selected answer'}).click();assert.equal(await page.locator('.quiz-option>button.selected').count(),1);
 await page.getByRole('button',{name:'Save & exit'}).click();await page.getByRole('button',{name:'My progress',exact:true}).click();await page.getByText('Signs learned',{exact:true}).waitFor();assert.equal(await page.locator('.progress-stats .panel').first().locator('small').textContent(),'/ 72');
 assert.deepEqual(errors,[]);await context.close();
 const web=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await web.addInitScript(stub);const mobile=await web.newPage();await mobile.goto('http://127.0.0.1:5173',{waitUntil:'networkidle'});await mobile.getByRole('button',{name:'Hear Letter A',exact:true}).click();await waitSpeech(mobile,'__speech','A');assert(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'no horizontal mobile overflow');await mobile.screenshot({path:'.cache/signbridge-v205-mobile.png',fullPage:true});await web.close();
 console.log('PASS: charcoal/teal UI, 72 signs, alphabet/number/everyday/modal/practice/live/quiz speakers, browser fallback, mobile layout, and local progress');
}finally{await browser.close();}
