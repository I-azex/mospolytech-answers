// Background service worker: сканирует английский курс, находит тесты с попытками < 2 мин
// и автоматически открывает их на переделку с таймером (таймер работает в content.js).
const BASE = 'https://online.mospolytech.ru';
const COURSE_ID = 3323;
const MAX_SECTIONS = 14;
const FAST_LIMIT_SEC = 120;

let scanState = { running: false, total: 0, done: 0, found: [], opened: 0, status: '', error: '' };
let scanning = false;

async function fetchText(url) {
  const r = await fetch(url, { credentials: 'include' });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
  return await r.text();
}

function stripTags(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&laquo;/g, '«')
    .replace(/&raquo;/g, '»')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ');
}

function parseDurationSec(html) {
  const text = stripTags(html);
  const m = text.match(/(?:Затраченное время|Время выполнения|Time taken)[^0-9]{0,80}([^.]{0,160})/i);
  if (!m) return null;
  const s = m[1].slice(0, 160);
  let sec = 0, found = false;
  const re = /(\d+)\s*(дн[а-я]*|день|дней|сут[а-я]*|час[а-я]*|ч|hours?|hrs?|h|минут[а-я]*|мин[а-я]*|minutes?|mins?|min|m|секунд[а-я]*|сек[а-я]*|seconds?|secs?|sec|s)\b/gi;
  let mm;
  while ((mm = re.exec(s))) {
    const n = parseInt(mm[1], 10);
    const u = mm[2].toLowerCase();
    found = true;
    if (/^дн|^день|^дней|^сут|^day/.test(u)) sec += n * 86400;
    else if (/^час|^ч$|^hour|^hr|^h$/.test(u)) sec += n * 3600;
    else if (/^мин|^min|^m$/.test(u)) sec += n * 60;
    else sec += n;
  }
  return found ? sec : null;
}

function extractQuizIds(html, set) {
  const re = /\/mod\/quiz\/view\.php\?id=(\d+)/g;
  let m;
  while ((m = re.exec(html))) set.add(m[1]);
}

function parseAttemptIds(html) {
  const ids = new Set();
  const re = /\/mod\/quiz\/review\.php\?attempt=(\d+)(?:&amp;|&)cmid=(\d+)/g;
  let m;
  while ((m = re.exec(html))) ids.add(m[1]);
  return Array.from(ids);
}

async function scanQuiz(id) {
  const html = await fetchText(BASE + '/mod/quiz/view.php?id=' + id);
  const noMore = /У Вас больше нет попыток/.test(html);
  const canRetry = /Пройти тест заново/.test(html);
  const canStart = /Пройти тест/.test(html) && !/Пройти тест заново/.test(html);
  if (noMore || (!canRetry && !canStart)) return null;

  // проверка лимита попыток
  const limM = stripTags(html).match(/Разрешено попыток:\s*(\d+)/);
  const attempts = parseAttemptIds(html);
  if (limM && attempts.length >= parseInt(limM[1], 10)) return null;
  if (!attempts.length) return null;

  // проверяем последнюю (и пару предыдущих) попыток: если была выполнена меньше чем за 2 минуты
  const check = attempts.slice(-3).reverse();
  for (const att of check) {
    try {
      const rh = await fetchText(BASE + '/mod/quiz/review.php?attempt=' + att + '&cmid=' + id);
      const sec = parseDurationSec(rh);
      if (sec !== null && sec < FAST_LIMIT_SEC) return { id: id, attempt: att, seconds: sec };
    } catch (e) { /* review может быть недоступен */ }
  }
  return null;
}

function saveState() {
  try { chrome.storage.local.set({ mospScanState: scanState }); } catch (e) {}
}

async function closeTabById(tabId) {
  try { await chrome.tabs.remove(tabId); } catch (e) {}
}

async function scanAndRedo() {
  if (scanning) return;
  scanning = true;
  scanState = { running: true, total: 0, done: 0, found: [], opened: 0, status: 'Собираю список тестов курса…', error: '' };
  saveState();
  try {
    const quizIds = new Set();
    for (let s = 0; s < MAX_SECTIONS; s++) {
      try {
        const h = await fetchText(BASE + '/course/view.php?id=' + COURSE_ID + '&section=' + s);
        extractQuizIds(h, quizIds);
      } catch (e) {}
    }
    const ids = Array.from(quizIds);
    scanState.total = ids.length;
    scanState.status = 'Проверяю тесты: 0 / ' + ids.length;
    saveState();

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      try {
        const res = await scanQuiz(id);
        if (res) {
          scanState.found.push(res);
          scanState.status = 'Найден тест ' + id + ' (' + res.seconds + ' сек). Проверено ' + (i + 1) + ' / ' + ids.length;
          saveState();
        }
      } catch (e) {}
      scanState.done = i + 1;
      if (i % 3 === 0) saveState();
    }

    scanState.status = 'Открываю найденные тесты (' + scanState.found.length + ')…';
    saveState();

    for (const f of scanState.found) {
      try {
        await chrome.tabs.create({
          url: BASE + '/mod/quiz/view.php?id=' + f.id + '&mosp_redo=1',
          active: false
        });
        scanState.opened++;
        saveState();
      } catch (e) {}
    }
    scanState.status = 'Готово: найдено ' + scanState.found.length + ', открыто ' + scanState.opened + ' тестов на переделку.';
  } catch (e) {
    scanState.error = String(e);
    scanState.status = 'Ошибка: ' + String(e);
  } finally {
    scanState.running = false;
    scanning = false;
    saveState();
  }
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg) return;
  if (msg.type === 'scanAndRedo') {
    scanAndRedo();
    sendResponse({ ok: true });
    return true;
  }
  if (msg.type === 'getScanState') {
    sendResponse(scanState);
    return true;
  }
  if (msg.type === 'closeTab') {
    if (sender && sender.tab && sender.tab.id) closeTabById(sender.tab.id);
    sendResponse({ ok: true });
    return true;
  }
});
