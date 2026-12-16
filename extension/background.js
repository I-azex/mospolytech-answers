// Background service worker: сканирует английский курс, находит тесты с последней попыткой < 2 мин
// и автоматически открывает их на переделку с таймером (таймер работает в content.js).
const BASE = 'https://online.mospolytech.ru';
const COURSE_ID = 3323;
const MAX_SECTIONS = 14;
const FAST_LIMIT_SEC = 120;
const MAX_PARALLEL_TABS = 6;

let scanState = { running: false, total: 0, done: 0, found: [], opened: 0, status: '', error: '' };
let scanning = false;

async function fetchText(url) {
  const r = await fetch(url, { credentials: 'include', cache: 'no-store' });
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
  // В Moodle МосПолитеха поле называется «Прошло времени» (в старых версиях — «Затраченное время»).
  const m = text.match(/(?:Прошло времени|Затраченное время|Время выполнения|Time taken)[^0-9]{0,80}([^.]{0,160})/i);
  if (!m) return null;
  const s = m[1].slice(0, 160);
  let sec = 0, found = false;
  const re = /(\d+)\s*(дн[а-я]*|день|дней|сут[а-я]*|час[а-я]*|ч\.?|hours?|hrs?|h|минут[а-я]*|мин[а-я]*|minutes?|mins?|min|m|секунд[а-я]*|сек[а-я]*|seconds?|secs?|sec|s)\b/gi;
  let mm;
  while ((mm = re.exec(s))) {
    const n = parseInt(mm[1], 10);
    const u = mm[2].toLowerCase();
    found = true;
    if (/^дн|^день|^дней|^сут|^day/.test(u)) sec += n * 86400;
    else if (/^час|^ч|^hour|^hr|^h$/.test(u)) sec += n * 3600;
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
  return Array.from(ids).sort(function (a, b) { return Number(a) - Number(b); });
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

  // Проверяем только последнюю (самую свежую) завершённую попытку:
  // если её время меньше 2 минут — тест нужно переделать.
  const latest = attempts[attempts.length - 1];
  try {
    const rh = await fetchText(BASE + '/mod/quiz/review.php?attempt=' + latest + '&cmid=' + id);
    const sec = parseDurationSec(rh);
    if (sec !== null && sec < FAST_LIMIT_SEC) return { id: id, attempt: latest, seconds: sec };
  } catch (e) { /* review может быть недоступен */ }
  return null;
}

function saveState() {
  try { chrome.storage.local.set({ mospScanState: scanState }); } catch (e) {}
}

async function closeTabById(tabId) {
  try { await chrome.tabs.remove(tabId); } catch (e) {}
}

// Очередь открытия вкладок: не более MAX_PARALLEL_TABS одновременно.
async function getQueue() {
  try {
    const v = await chrome.storage.local.get({ mospTabQueue: [] });
    return Array.isArray(v.mospTabQueue) ? v.mospTabQueue : [];
  } catch (e) { return []; }
}
async function setQueue(q) {
  try { await chrome.storage.local.set({ mospTabQueue: q }); } catch (e) {}
}
let pumping = false;
async function pumpQueue() {
  if (pumping) return;
  pumping = true;
  try {
    let queue = await getQueue();
    if (!queue.length) return;
    let active = 0;
    try { active = (await chrome.tabs.query({ url: BASE + '/mod/quiz/*' })).length; } catch (e) {}
    // Реально работающие вкладки переделки помечаем через sessionStorage нельзя,
    // поэтому считаем вкладки, открытые этой очередью (храним их id).
    const v = await chrome.storage.local.get({ mospRedoTabs: [] });
    const redoIds = Array.isArray(v.mospRedoTabs) ? v.mospRedoTabs : [];
    const live = [];
    for (const tid of redoIds) {
      try { await chrome.tabs.get(tid); live.push(tid); } catch (e) {}
    }
    if (live.length !== redoIds.length) await chrome.storage.local.set({ mospRedoTabs: live });
    while (live.length < MAX_PARALLEL_TABS && queue.length) {
      const f = queue.shift();
      try {
        const tab = await chrome.tabs.create({
          url: BASE + '/mod/quiz/view.php?id=' + f.id + '&mosp_redo=1',
          active: false
        });
        live.push(tab.id);
        scanState.opened++;
        saveState();
      } catch (e) {}
    }
    await setQueue(queue);
    await chrome.storage.local.set({ mospRedoTabs: live });
  } catch (e) {
  } finally {
    pumping = false;
  }
}

chrome.tabs.onRemoved.addListener(function (tabId) {
  chrome.storage.local.get({ mospRedoTabs: [] }, function (v) {
    const ids = (v.mospRedoTabs || []).filter(function (x) { return x !== tabId; });
    chrome.storage.local.set({ mospRedoTabs: ids }, function () { pumpQueue(); });
  });
});
chrome.runtime.onStartup.addListener(function () { pumpQueue(); });
chrome.runtime.onInstalled.addListener(function () { pumpQueue(); });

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

    scanState.status = 'Ставлю в очередь на переделку: ' + scanState.found.length + ' тестов…';
    saveState();
    await setQueue(scanState.found.map(function (f) { return { id: f.id, attempt: f.attempt, seconds: f.seconds }; }));
    await pumpQueue();
    scanState.status = 'Готово: найдено ' + scanState.found.length + ', запущено в работу ' + scanState.opened + ' (очередь по ' + MAX_PARALLEL_TABS + ' вкладок).';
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
