import fs from 'node:fs';
import path from 'node:path';
import { alphabet, everyday, numbers } from '../src/data.js';
import { quizQuestions } from '../src/quizData.js';

const signs = [
  ...alphabet.map(s => ({ ...s, kind: 'alphabet', image: `/signs/${s.letter}.jpg`, video: `/signs/${s.letter}.mp4` })),
  ...everyday.map(s => ({ ...s, kind: 'everyday', image: `/signs/${s.letter}.jpg`, video: `/signs/${s.letter}.mp4`, source: s.video })),
  ...numbers,
];
const questions = quizQuestions;
fs.mkdirSync('python/signbridge', { recursive: true });
fs.writeFileSync('python/signbridge/content.json', JSON.stringify({ signs, questions }, null, 2));
console.log(`Python content: ${signs.length} signs, ${questions.length} quiz questions`);
