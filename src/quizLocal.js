import { quizQuestions } from './quizData.js';

const draftKey = 'signbridge-quiz-draft';
const historyKey = 'signbridge-quiz-history';
function read(key, fallback) { try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback; } catch { return fallback; } }
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
const question = (id, reveal = false) => {
  const item = quizQuestions.find(value => value.id === id);
  if (!item) throw new Error('Question not found.');
  const { answer, explanation, ...safe } = item;
  return reveal ? item : safe;
};
function state() {
  const draft = read(draftKey, null);
  if (!draft || !Array.isArray(draft.questionIds) || !draft.questionIds.length) return null;
  const current = Math.min(draft.current || 0, draft.questionIds.length - 1);
  return { ...draft, current, total: draft.questionIds.length, question: question(draft.questionIds[current]) };
}
function history() { return read(historyKey, []); }
export function localQuiz(method, params = {}) {
  if (method === 'quiz.state') return state();
  if (method === 'quiz.history') return history();
  if (method === 'quiz.start') {
    if (params.resume !== false && state()) return state();
    const ids = quizQuestions.map(item => item.id);
    for (let index = ids.length - 1; index > 0; index--) { const next = Math.floor(Math.random() * (index + 1)); [ids[index], ids[next]] = [ids[next], ids[index]]; }
    save(draftKey, { questionIds: ids.slice(0, 10), answers: {}, current: 0, updatedAt: new Date().toISOString() });
    return state();
  }
  if (method === 'quiz.answer') {
    const draft = state();
    if (!draft || !draft.questionIds.includes(params.questionId)) throw new Error('No active quiz question.');
    if (!Number.isInteger(params.option) || params.option < 0 || params.option >= 4) throw new Error('Choose one of the four answers.');
    const index = draft.questionIds.indexOf(params.questionId);
    draft.answers[params.questionId] = params.option;
    draft.current = params.move === false ? index : Math.min(index + 1, draft.total - 1);
    draft.updatedAt = new Date().toISOString();
    save(draftKey, { questionIds: draft.questionIds, answers: draft.answers, current: draft.current, updatedAt: draft.updatedAt });
    return state();
  }
  if (method === 'quiz.finish') {
    const draft = state();
    if (!draft) throw new Error('No quiz draft is available.');
    if (Object.keys(draft.answers).length !== draft.total) throw new Error('Answer every question before finishing.');
    const results = draft.questionIds.map(id => { const item = question(id, true), chosen = draft.answers[id]; return { id, prompt: item.prompt, chosen, answer: item.answer, correct: chosen === item.answer, explanation: item.explanation }; });
    const score = results.filter(item => item.correct).length;
    const entries = history();
    const id = (entries[0]?.id || 0) + 1;
    save(historyKey, [{ id, score, total: draft.total, completed_at: new Date().toISOString() }, ...entries].slice(0, 20));
    save(draftKey, null);
    return { score, total: draft.total, results };
  }
  if (method === 'quiz.discard') { save(draftKey, null); return { ok: true }; }
  throw new Error(`Unknown quiz method: ${method}`);
}
