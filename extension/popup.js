(function () {
  'use strict';
  const DB = window.MOSP_ANSWERS || [];
  const input = document.getElementById('q');
  const list = document.getElementById('list');
  const hint = document.getElementById('hint');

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

  // Автозапуск таймера на страницах тестов
  const autoCb = document.getElementById('autostart');
  if (autoCb && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get({ mospAutostart: false }, function (v) {
      autoCb.checked = !!(v && v.mospAutostart);
    });
    autoCb.addEventListener('change', function () {
      chrome.storage.local.set({ mospAutostart: autoCb.checked });
    });
  }
})();
