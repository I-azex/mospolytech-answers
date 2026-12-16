(function () {
  'use strict';
  const DB = window.MOSP_ANSWERS || [];
  const input = document.getElementById('q');
  const list = document.getElementById('list');
  const hint = document.getElementById('hint');
  const tmin = document.getElementById('tmin');
  const tmax = document.getElementById('tmax');
  const autoCb = document.getElementById('autostart');
  const scanBtn = document.getElementById('scan');
  const statusEl = document.getElementById('status');

  function norm(s) { return (s || '').toLowerCase().replace(/ё/g, 'е'); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  const totalItems = DB.reduce(function (s, q) { return s + q.items.length; }, 0);

  function search() {
    const query = norm(input.value).trim();
    let res = [];
    if (!query) {
      hint.textContent = 'В базе: ' + DB.length + ' тестов, ' + totalItems + ' записей. Начните вводить запрос.';
      list.innerHTML = '';
      return;
    }
    DB.forEach(function (quiz) {
      quiz.items.forEach(function (it) {
        const hay = norm(quiz.id + ' ' + quiz.name + ' ' + it.q + ' ' + it.a);
        if (hay.indexOf(query) !== -1) res.push({ quiz: quiz, item: it });
      });
    });
    hint.textContent = 'Найдено: ' + res.length;
    res = res.slice(0, 80);
    list.innerHTML = res.map(function (r, i) {
      return '<div class="card"><div class="quiz">' + esc(r.quiz.id) + ' · ' + esc(r.quiz.name) + '</div>' +
        '<div class="q">' + esc(r.item.q) + '</div>' +
        '<div class="a">' + esc(r.item.a || '—') + '</div>' +
        '<button class="copy" data-i="' + i + '">Копировать ответ</button></div>';
    }).join('');
    list.querySelectorAll('button.copy').forEach(function (b) {
      b.addEventListener('click', function () {
        const r = res[Number(b.getAttribute('data-i'))];
        if (r && navigator.clipboard) navigator.clipboard.writeText(r.item.a || '');
        b.textContent = 'Скопировано';
        setTimeout(function () { b.textContent = 'Копировать ответ'; }, 1200);
      });
    });
  }

  input.addEventListener('input', search);
  search();

  // Настройки таймера и автозапуска
  if (chrome.storage && chrome.storage.local) {
    chrome.storage.local.get({ mospTimerMin: 7, mospTimerMax: 10, mospAutostart: false }, function (v) {
      tmin.value = v.mospTimerMin != null ? v.mospTimerMin : 7;
      tmax.value = v.mospTimerMax != null ? v.mospTimerMax : 10;
      autoCb.checked = !!v.mospAutostart;
    });
    function saveTimer() {
      let a = parseFloat(tmin.value), b = parseFloat(tmax.value);
      if (!isFinite(a) || a <= 0) a = 7;
      if (!isFinite(b) || b <= 0) b = 10;
      chrome.storage.local.set({ mospTimerMin: a, mospTimerMax: b });
    }
    tmin.addEventListener('change', saveTimer);
    tmax.addEventListener('change', saveTimer);
    autoCb.addEventListener('change', function () {
      chrome.storage.local.set({ mospAutostart: autoCb.checked });
    });

    let poll = null;
    function renderState(st) {
      if (!st) { statusEl.textContent = ''; return; }
      let txt = st.status || '';
      if (st.error) txt += '\nОшибка: ' + st.error;
      if (st.found && st.found.length) {
        txt += '\nНайдено: ' + st.found.map(function (f) { return f.id + ' (' + f.seconds + ' сек)'; }).join(', ');
      }
      statusEl.textContent = txt;
    }
    chrome.storage.local.get({ mospScanState: null }, function (v) { renderState(v.mospScanState); });
    scanBtn.addEventListener('click', function () {
      chrome.runtime.sendMessage({ type: 'scanAndRedo' }, function () {});
      if (poll) clearInterval(poll);
      poll = setInterval(function () {
        chrome.runtime.sendMessage({ type: 'getScanState' }, function (st) {
          renderState(st);
          if (st && st.running === false) { clearInterval(poll); poll = null; }
        });
      }, 1500);
    });
  }
})();
