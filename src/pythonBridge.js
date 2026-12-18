export function isDesktop() { return window.signbridgeDesktop?.isDesktop === true; }

export async function python(method, params = {}) {
  if (window.signbridgeDesktop?.request) return window.signbridgeDesktop.request(method, params);
  try {
    const response = await fetch('/api/python', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method, params }), signal: AbortSignal.timeout(15000) });
    if (!response.ok && response.status === 404) throw new Error('Python engine unavailable');
    const data = await response.json();
    if (data.error) { const error = new Error(data.error.message); error.code = data.error.code; throw error; }
    return data.result;
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError' || error.message.includes('fetch') || error.message.includes('unavailable') || error.message.includes('JSON')) {
      const unavailable = new Error('The Python engine is unavailable. Start it for Python-backed features, or use the Windows app.'); unavailable.code = 'ENGINE_UNAVAILABLE'; throw unavailable;
    }
    throw error;
  }
}

export async function health() { try { return await python('health'); } catch { return null; } }
