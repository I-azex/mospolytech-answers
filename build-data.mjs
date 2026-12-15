// Собирает extension/data.js из answers/answers.md
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const md = fs.readFileSync(path.join(root, 'answers', 'answers.md'), 'utf8');
const lines = md.split(/\r?\n/);

const quizzes = [];
let current = null;
let section = '';
let i = 0;

function pushQuiz(id, name, pct) {
  current = { id: String(id), name: name.trim(), pct: pct ? Number(pct) : null, items: [] };
  quizzes.push(current);
}

while (i < lines.length) {
  const line = lines[i].trim();

  if (line.startsWith('## ')) {
    section = line;
    current = null;
    i++;
    continue;
  }

  // Секция 1.4: ### 63435 1.1.1 Numbers in our life - a — 100%
  let m = line.match(/^###\s+(\d{4,6})\s+(.+?)(?:\s+—\s+([\d.,]+)%)?\s*$/);
  if (m && /^##\s+1\.4\./.test(section)) {
    pushQuiz(m[1], m[2], m[3]);
    i++;
    continue;
  }

  // Псевдо-ключи 1.2/1.3: - 66065: ...
  m = line.match(/^-\s+(\d{4,6})\s+(.+?)\s*:\s*(.+)$/);
  if (m && current === null && /^##\s+1\.[23]\./.test(section)) {
    const q = { q: m[2].trim(), a: m[3].trim() };
    let z = quizzes.find((x) => x.id === m[1]);
    if (!z) { z = { id: m[1], name: m[2].trim(), pct: null, items: [] }; quizzes.push(z); }
    z.items.push(q);
    i++;
    continue;
  }

  // Секция ОРГ: markdown-таблицы | № | Вопрос | Ответ |
  if (/^##\s+2\.1\./.test(section) || /^##\s+2\.2\./.test(section)) {
    m = line.match(/^\|\s*\d+\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|$/);
    if (m) {
      const orgId = /^##\s+2\.1\./.test(section) ? 'ORG-30' : 'ORG-20';
      const orgName = /^##\s+2\.1\./.test(section)
        ? 'ОРГ: Итоговый тест по всем разделам (30 вопросов)'
        : 'ОРГ: Итоговый тест по всем разделам (зачет, 20 вопросов)';
      let z = quizzes.find((x) => x.id === orgId);
      if (!z) { z = { id: orgId, name: orgName, pct: null, items: [] }; quizzes.push(z); }
      z.items.push({ q: m[1].replace(/\*\*/g, '').trim(), a: m[2].replace(/\*\*/g, '').trim() });
      i++;
      continue;
    }
  }

  // Вопрос/ответ в секции 1.4
  m = line.match(/^\*\*Q\d+\*\*\s*(.+)$/);
  if (m && current) {
    const q = m[1].trim();
    let a = '';
    if (i + 1 < lines.length) {
      const nl = lines[i + 1].trim();
      const am = nl.match(/^Ответ:\s*(.*)$/);
      if (am) { a = am[1].trim(); i++; }
    }
    if (a === '—') a = '';
    current.items.push({ q, a });
    i++;
    continue;
  }

  i++;
}

const out = '// Автогенерация из answers/answers.md (build-data.mjs)\n' +
  'window.MOSP_ANSWERS = ' + JSON.stringify(quizzes, null, 1) + ';\n';
fs.mkdirSync(path.join(root, 'extension'), { recursive: true });
fs.writeFileSync(path.join(root, 'extension', 'data.js'), out, 'utf8');

const withItems = quizzes.filter((q) => q.items.length);
console.log('quizzes:', quizzes.length, 'with items:', withItems.length, 'items:', quizzes.reduce((s, q) => s + q.items.length, 0));
