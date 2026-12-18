import { alphabet, everyday, numbers } from './data.js';
import { isDesktop, python } from './pythonBridge.js';

const digitWords = ['zero','one','two','three','four','five','six','seven','eight','nine'];
const aliases = new Map([
  ...alphabet.map(sign => [sign.letter.toLowerCase(), sign.letter]),
  ...alphabet.map(sign => [sign.title.toLowerCase(), sign.letter]),
  ...numbers.map(sign => [sign.letter, digitWords[Number(sign.letter)]]),
  ...numbers.map(sign => [sign.title.toLowerCase(), digitWords[Number(sign.letter)]]),
  ...everyday.map(sign => [sign.letter, sign.speech || sign.title]),
  ...everyday.map(sign => [sign.title.toLowerCase(), sign.speech || sign.title]),
  ['thankyou','Thank you'], ['i love you','I love you'], ['see you later','See you later'], ['i miss you','I miss you'], ['good luck','Good luck'],
]);

export function speechText(value) {
  if (value == null) return '';
  const text = String(value).trim().replace(/\s+/g, ' ');
  if (!text) return '';
  if (aliases.has(text.toLowerCase())) return aliases.get(text.toLowerCase());
  if (/^\d+$/.test(text)) return [...text].map(digit => digitWords[Number(digit)]).join(' ');
  let result = text;
  for (const sign of everyday) {
    if (sign.letter.includes('-')) {
      const pattern = new RegExp(`\\b${sign.letter.replace(/-/g, '[- ]')}\\b`, 'gi');
      result = result.replace(pattern, sign.speech || sign.title);
    }
  }
  return result.replace(/\b\d+\b/g, match => [...match].map(digit => digitWords[Number(digit)]).join(' '));
}

let browserQueue = false;
export function primeSpeech() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try { if (window.speechSynthesis.paused) window.speechSynthesis.resume(); } catch (_) {}
}

function browserSpeak(text, { cancel = true, rate = 0.88 } = {}) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return Promise.resolve({ ok: false, error: 'Speech is not supported in this browser.' });
  return new Promise(resolve => {
    try {
      const synthesis = window.speechSynthesis;
      if (cancel) synthesis.cancel();
      if (synthesis.paused) synthesis.resume();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US'; utterance.rate = rate; utterance.volume = 1; utterance.pitch = 1;
      const voices = synthesis.getVoices?.() || [];
      const voice = voices.find(item => item.localService && /^en[-_]US$/i.test(item.lang)) || voices.find(item => /^en[-_]US$/i.test(item.lang)) || voices.find(item => /^en/i.test(item.lang));
      if (voice) utterance.voice = voice;
      let settled = false;
      const finish = (result) => { if (!settled) { settled = true; browserQueue = false; resolve(result); } };
      utterance.onstart = () => finish({ ok: true, engine: 'browser', text });
      utterance.onend = () => finish({ ok: true, engine: 'browser', text });
      utterance.onerror = event => finish({ ok: false, error: event.error === 'not-allowed' ? 'Allow sound in your browser, then try the speaker again.' : event.error === 'canceled' || event.error === 'interrupted' ? 'Speech was interrupted.' : 'No speech voice is available in this browser.' });
      browserQueue = true; synthesis.speak(utterance);
      // Some browser engines never emit onstart/onend for a queued utterance.
      setTimeout(() => { if (synthesis.speaking || voices.length) finish({ ok: true, engine: 'browser', text }); else finish({ ok: false, error: 'No speech voice is available in this browser.' }); }, 3000);
    } catch (error) { browserQueue = false; resolve({ ok: false, error: error.message || 'Speech is unavailable.' }); }
  });
}

export async function speak(value, options = {}) {
  const text = speechText(value);
  if (!text) return { ok: false, error: 'No text to speak.' };
  if (isDesktop()) {
    try {
      const response = await python('speech.say', { text, wait: options.wait ?? false });
      if (response?.ok) return { ...response, text };
      if (response?.error) options.desktopError = response.error;
    } catch (error) { options.desktopError = error.message; }
  }
  const fallback = await browserSpeak(text, options);
  if (!fallback.ok && options.desktopError) return { ok: false, error: options.desktopError };
  return fallback;
}

export function isBrowserSpeaking() { return browserQueue; }
