let registration = null;
let installPrompt = null;
const listeners = new Set();

function emit(value) { listeners.forEach(listener => listener(value)); }

export function subscribePWA(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export function getInstallPrompt() { return installPrompt; }
export function isInstalled() { return window.signbridgeDesktop?.isDesktop === true || window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true; }

export async function registerPWA() {
  if (window.signbridgeDesktop?.isDesktop) { emit({ type: 'OFFLINE_READY', failed: 0, total: 1 }); return null; }
  if (!('serviceWorker' in navigator)) { emit({ supported: false }); return null; }
  try {
    registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    navigator.serviceWorker.addEventListener('message', event => emit(event.data || {}));
    await navigator.serviceWorker.ready;
    const urls = performance.getEntriesByType('resource').map(entry => entry.name).filter(url => url.startsWith(location.origin));
    const entry = document.querySelector('script[type="module"]')?.src;
    if (entry) urls.push(entry);
    const worker = navigator.serviceWorker.controller || registration.active;
    worker?.postMessage({ type: 'CACHE_URLS', urls });
    worker?.postMessage({ type: 'CACHE_ALL' });
    emit({ type: 'SW_READY' });
    return registration;
  } catch (error) {
    emit({ supported: false, error: error.message });
    return null;
  }
}

export function listenForInstall() {
  const onPrompt = event => { event.preventDefault(); installPrompt = event; emit({ type: 'INSTALL_AVAILABLE' }); };
  const onInstalled = () => { installPrompt = null; emit({ type: 'APP_INSTALLED' }); };
  window.addEventListener('beforeinstallprompt', onPrompt);
  window.addEventListener('appinstalled', onInstalled);
  return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
}

export async function promptInstall() {
  if (!installPrompt) return 'unavailable';
  const prompt = installPrompt; installPrompt = null;
  await prompt.prompt();
  const choice = await prompt.userChoice;
  return choice.outcome;
}

export function prepareOffline() {
  const worker = navigator.serviceWorker?.controller || registration?.active;
  worker?.postMessage({ type: 'CACHE_ALL' });
}
