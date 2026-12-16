(function () {
  'use strict';
  if (window.top !== window) return;
  if (document.getElementById('mosp-ans-fab')) return;

  const DB = window.MOSP_ANSWERS || [];

  function norm(s) {
    return (s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').replace(/\s+/g, ' ').trim();
  }
  function tokens(s) {
    return norm(s).split(' ').filter(Boolean);
  }
  function score(q, item) {
    const a = norm(q), b = norm(item.q);
    if (!a || !b) return 0;
    if (a === b) return 10;
    if (Math.min(a.length, b.length) >= 4 && (a.indexOf(b) !== -1 || b.indexOf(a) !== -1)) {
      const sh = Math.min(a.length, b.length), lg = Math.max(a.length, b.length);
      return 5 + sh / Math.max(lg, 1);
    }
    const ta = new Set(tokens(q)), tb = new Set(tokens(item.q));
    let inter = 0;
    tb.forEach(function (t) { if (ta.has(t)) inter++; });
    return (2 * inter) / Math.max(ta.size + tb.size, 1);
  }
  function bestMatch(qtext) {
    let best = null, bs = 0;
    for (const quiz of DB) {
      for (const it of quiz.items) {
        if (!it.a) continue;
        const s = score(qtext, it);
        if (s > bs) { bs = s; best = { quiz: quiz, item: it, score: s }; }
      }
    }
    return bs >= 0.62 ? best : null;
  }

  const ORG_ALIASES = { '405201': 'ORG-30', '429817': 'ORG-20' };
  function currentQuiz() {
    try {
      const cmid = new URL(location.href).searchParams.get('cmid');
      if (!cmid) return null;
      const id = ORG_ALIASES[cmid] || cmid;
      return DB.find(function (q) { return String(q.id) === String(id); }) || null;
    } catch (e) { return null; }
  }
  function matchForQuestion(qtext, quiz) {
    if (quiz && quiz.items && quiz.items.length === 1 && quiz.items[0].a) {
      return { quiz: quiz, item: quiz.items[0], score: 1 };
    }
    if (quiz && quiz.items && quiz.items.length) {
      let best = null, bs = 0;
      for (const it of quiz.items) {
        if (!it.a) continue;
        const s = score(qtext, it);
        if (s > bs) { bs = s; best = { quiz: quiz, item: it, score: s }; }
      }
      if (bs >= 0.45) return best;
    }
    return bestMatch(qtext);
  }

  function qType(que) {
    const m = (que.className || '').match(/que\s+(\w+)/);
    return m ? m[1] : '';
  }
  function qText(que) {
    const el = que.querySelector('.qtext') || que;
    return (el.innerText || '').replace(/\s+/g, ' ').trim();
  }
  function fire(el, ev) {
    el.dispatchEvent(new Event(ev, { bubbles: true }));
  }
  function setVal(el, v) {
    el.value = v;
    fire(el, 'input');
    fire(el, 'change');
  }

  function fillQuestion(que, answer) {
    const type = qType(que);
    const parts = String(answer || '').split(/\s*\|\s*/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!parts.length) return false;

    if (type === 'shortanswer') {
      const inputs = Array.from(que.querySelectorAll('input[type=text]'));
      if (!inputs.length) return false;
      inputs.forEach(function (inp, i) { if (parts[i] !== undefined) setVal(inp, parts[i]); });
      return true;
    }

    if (type === 'multichoice' || type === 'truefalse') {
      const inputs = Array.from(que.querySelectorAll('input[type=radio],input[type=checkbox]'))
        .filter(function (inp) { return !/flagged/.test(inp.name || ''); });
      function labelFor(inp) {
        const el = document.getElementById(inp.id + '_label');
        if (el) return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        const lab = que.querySelector('label[for="' + inp.id + '"]') || inp.closest('label');
        if (lab) return (lab.innerText || lab.textContent || '').replace(/\s+/g, ' ').trim();
        const p = inp.closest('.r0,.r1');
        if (p) { const f = p.querySelector('.flex-fill,.ml-1'); return ((f || p).textContent || '').replace(/\s+/g, ' ').trim(); }
        return String(inp.value || '');
      }
      const opts = inputs.map(function (inp) {
        const t = labelFor(inp);
        return { inp: inp, t: t, k: norm(t) || t.toLowerCase() };
      });
      const chosen = new Set();
      parts.forEach(function (part) {
        const pk = norm(part) || String(part).toLowerCase();
        let idx = opts.findIndex(function (o) { return o.k === pk; });
        if (idx < 0) {
          let bs = 0, best = -1;
          opts.forEach(function (o, i) {
            if (!o.k) return;
            let s = 0;
            if (o.k.indexOf(pk) !== -1 || pk.indexOf(o.k) !== -1) {
              s = 0.5 + 0.4 * Math.min(o.k.length, pk.length) / Math.max(o.k.length, pk.length);
            } else {
              const sc = score(part, { q: o.t });
              if (sc > 0.6) s = sc;
            }
            if (s > bs) { bs = s; best = i; }
          });
          if (best >= 0 && bs >= 0.6) idx = best;
        }
        if (idx >= 0) chosen.add(opts[idx].inp);
      });
      inputs.forEach(function (inp) {
        const want = chosen.has(inp);
        if (inp.checked !== want) inp.click();
      });
      return chosen.size > 0;
    }

    if (type === 'gapselect') {
      const sels = Array.from(que.querySelectorAll('select'));
      let any = false;
      parts.forEach(function (p, i) {
        let m = p.match(/^Blank\s+(\d+)\s*:\s*(.+)$/i);
        const idx = m ? Number(m[1]) - 1 : i;
        const want = norm(m ? m[2] : p);
        const s = sels[idx];
        if (!s) return;
        const opt = Array.from(s.options).find(function (o) { return norm(o.textContent) === want; }) ||
          Array.from(s.options).find(function (o) { return norm(o.textContent).indexOf(want) !== -1; });
        if (opt) { s.value = opt.value; fire(s, 'change'); any = true; }
      });
      return any;
    }

    if (type === 'match' || type === 'ddmatch') {
      function clean(s) { return String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim(); }
      function imgBase(el) {
        const img = el && el.tagName === 'IMG' ? el : (el ? el.querySelector('img') : null);
        if (!img) return '';
        const m = (img.getAttribute('src') || '').match(/([^\/?#]+)(?:[?#].*)?$/);
        let fn = m ? m[1] : '';
        try { fn = decodeURIComponent(fn); } catch (e) {}
        return clean(fn.replace(/\.[a-z0-9]+$/i, ''));
      }
      function optKey(o) {
        let tx = clean(o.textContent);
        if (!tx) tx = imgBase(o);
        return tx;
      }
      const parsed = parts.map(function (p) {
        const m = p.match(/^(.+?)\s*->\s*(.+)$/);
        return m ? { l: clean(m[1]).toLowerCase(), r: clean(m[2]).toLowerCase() } : null;
      }).filter(Boolean);
      let any = false;
      Array.from(que.querySelectorAll('tr')).forEach(function (tr) {
        const leftCell = tr.querySelector('td.text');
        if (!leftCell) return;
        const sel = tr.querySelector('select');
        if (!sel) return;
        const left = (clean(leftCell.textContent) || imgBase(leftCell)).toLowerCase();
        let part = parsed.find(function (x) { return x.l === left; });
        if (!part && left.length > 1) part = parsed.find(function (x) { return x.l.indexOf(left) !== -1 || left.indexOf(x.l) !== -1; });
        if (!part) return;
        const opts = Array.from(sel.options).map(function (o) { return { o: o, k: optKey(o).toLowerCase() }; }).filter(function (x) { return x.k; });
        let hit = opts.find(function (x) { return x.k === part.r; });
        if (!hit && part.r.length > 1) hit = opts.find(function (x) { return x.k.indexOf(part.r) !== -1 || part.r.indexOf(x.k) !== -1; });
        if (hit) { sel.value = hit.o.value; fire(sel, 'change'); any = true; }
      });
      return any;
    }

    if (type === 'ddwtos') {
      const choices = {};
      Array.from(que.querySelectorAll('.draghome')).forEach(function (c) {
        if (/dragplaceholder/.test(c.className)) return;
        const m = c.className.match(/choice(\d+)/);
        if (m) choices[m[1]] = norm(c.innerText);
      });
      const trs = Array.from(que.querySelectorAll('tr'));
      let any = false;
      trs.forEach(function (tr) {
        const placeEl = tr.querySelector('[class*="place"]');
        if (!placeEl) return;
        const pm = placeEl.className.match(/place(\d+)/);
        if (!pm) return;
        const tds = tr.querySelectorAll('td');
        const left = norm(tds.length >= 2 ? tds[0].innerText : '');
        const part = parts.find(function (p) {
          const m = p.match(/^(.+?)\s*->\s*(.+)$/);
          if (!m) return false;
          const l = norm(m[1]);
          return l === left || (left && l.indexOf(left) !== -1) || (l && left.indexOf(l) !== -1);
        });
        if (!part) return;
        const m = part.match(/^(.+?)\s*->\s*(.+)$/);
        const want = norm(m[2]);
        const num = Object.keys(choices).find(function (k) { return choices[k] === want; });
        const inp = que.querySelector('input[name$="_p' + pm[1] + '"]');
        if (num && inp) { setVal(inp, num); any = true; }
      });
      return any;
    }

    if (type === 'ddimageortext') {
      function dragKey(c) {
        let tx = (c.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        if (!tx) {
          const img = c.tagName === 'IMG' ? c : c.querySelector('img');
          if (img) {
            const m = (img.getAttribute('src') || '').match(/([^\/?#]+)(?:[?#].*)?$/);
            let fn = m ? m[1] : '';
            try { fn = decodeURIComponent(fn); } catch (e) {}
            tx = fn.replace(/\.[a-z0-9]+$/i, '').replace(/\s+/g, ' ').trim();
          }
        }
        return tx;
      }
      const choices = {};
      Array.from(que.querySelectorAll('.draghome')).forEach(function (c) {
        if (/dragplaceholder/.test(c.className)) return;
        const cm = c.className.match(/choice(\d+)/);
        if (cm) choices[cm[1]] = dragKey(c);
      });
      let any = false;
      parts.forEach(function (p) {
        const m = p.match(/^p(\d+)\s*=\s*(#?)(.+)$/i);
        if (!m) return;
        const pn = m[1], raw = m[2] === '#' ? m[3] : m[3];
        let num = null;
        if (m[2] === '#' && /^\d+$/.test(raw)) {
          num = raw;
        } else {
          const want = norm(raw);
          Object.keys(choices).some(function (k) {
            if (norm(choices[k]) === want) { num = k; return true; }
            return false;
          });
          if (!num) {
            let bs = 0, best = null;
            Object.keys(choices).forEach(function (k) {
              const kn = norm(choices[k]);
              let s = 0;
              if (kn && want && (kn.indexOf(want) !== -1 || want.indexOf(kn) !== -1)) {
                s = 0.5 + 0.4 * Math.min(kn.length, want.length) / Math.max(kn.length, want.length);
              } else {
                const sc = score(raw, { q: choices[k] });
                if (sc > 0.6) s = sc;
              }
              if (s > bs) { bs = s; best = k; }
            });
            if (bs >= 0.6) num = best;
          }
        }
        const inp = que.querySelector('input[name$="_p' + pn + '"]');
        if (num && inp) { setVal(inp, num); any = true; }
      });
      return any;
    }

    if (type === 'ordering') {
      const lis = Array.from(que.querySelectorAll('li.sortableitem'));
      const ids = parts.map(function (p) {
        const pn = norm(p);
        const li = lis.find(function (l) { const ln = norm(l.innerText); return ln === pn || ln.indexOf(pn) !== -1 || pn.indexOf(ln) !== -1; });
        return li ? li.id : null;
      });
      const inp = que.querySelector('input[name*=":1_response_"]');
      if (inp && ids.every(Boolean)) { setVal(inp, ids.join(',')); return true; }
      return false;
    }

    return false;
  }

  const AUTO_KEY = 'mosp_auto';
  function isAuto() { try { return sessionStorage.getItem(AUTO_KEY) === '1'; } catch (e) { return false; } }
  function setAuto(v) { try { if (v) sessionStorage.setItem(AUTO_KEY, '1'); else sessionStorage.removeItem(AUTO_KEY); } catch (e) {} }
  function attemptId() { try { return new URL(location.href).searchParams.get('attempt') || 'x'; } catch (e) { return 'x'; } }
  function timerKey() { return 'mosp_timer_' + attemptId(); }
  function getTimer() { try { return JSON.parse(sessionStorage.getItem(timerKey()) || 'null'); } catch (e) { return null; } }
  function setTimer(deadline, delay) { try { sessionStorage.setItem(timerKey(), JSON.stringify({ deadline: deadline, delay: delay })); } catch (e) {} }
  function clearTimer() { try { sessionStorage.removeItem(timerKey()); } catch (e) {} }
  function clearAllAuto() { setAuto(false); clearTimer(); }
  let TIMER_MIN = 7, TIMER_MAX = 10, AUTOSTART = false;
  function loadSettings(cb) {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get({ mospTimerMin: 7, mospTimerMax: 10, mospAutostart: false }, function (v) {
        TIMER_MIN = Number(v.mospTimerMin); if (!isFinite(TIMER_MIN) || TIMER_MIN <= 0) TIMER_MIN = 7;
        TIMER_MAX = Number(v.mospTimerMax); if (!isFinite(TIMER_MAX) || TIMER_MAX <= 0) TIMER_MAX = 10;
        AUTOSTART = !!v.mospAutostart;
        if (cb) cb();
      });
    } else if (cb) cb();
  }
  function randomDelayMs() {
    const mn = Math.min(TIMER_MIN, TIMER_MAX), mx = Math.max(TIMER_MIN, TIMER_MAX);
    return Math.round((mn + Math.random() * (mx - mn)) * 60000);
  }
  function fmtLeft(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(s / 60), r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }
  function showCountdown(deadline) {
    const tick = function () {
      const fabEl = document.getElementById('mosp-ans-fab');
      const left = deadline - Date.now();
      if (fabEl) fabEl.textContent = left > 0 ? 'Ответы ● ' + fmtLeft(left) : 'Ответы ● авто';
      if (left <= 0) clearInterval(iv);
    };
    const iv = setInterval(tick, 1000);
    tick();
  }
  function nextButton() {
    return document.querySelector('input[name="next"]') ||
      Array.from(document.querySelectorAll('input[type=submit],button')).find(function (b) {
        return /Закончить попытку|Далее|Next|Следующая/i.test((b.value || b.textContent || ''));
      });
  }
  function fillPage() {
    const ques = Array.from(document.querySelectorAll('.que'));
    const quiz = currentQuiz();
    let filled = 0, missed = 0;
    ques.forEach(function (q) {
      const m = matchForQuestion(qText(q), quiz);
      if (m) { if (fillQuestion(q, m.item.a)) filled++; } else missed++;
    });
    return { filled: filled, missed: missed, total: ques.length };
  }
  function runAuto() {
    const path = location.pathname;
    if (path.indexOf('attempt.php') !== -1) {
      const res = fillPage();
      try { sessionStorage.setItem('mosp_last', JSON.stringify(res)); } catch (e) {}
      setTimeout(function () { const b = nextButton(); if (b) b.click(); }, 800);
    } else if (path.indexOf('summary.php') !== -1) {
      setTimeout(function () {
        const b = Array.from(document.querySelectorAll('button,input[type=submit]')).find(function (x) {
          return /Отправить всё и завершить тест/.test(x.textContent || x.value || '');
        });
        if (b) b.click();
        setTimeout(function () {
          const mod = document.querySelector('.modal.show') || document.querySelector('.modal');
          if (mod) {
            const ok = Array.from(mod.querySelectorAll('button')).find(function (x) {
              return /Отправить всё и завершить тест/.test(x.textContent || '');
            });
            if (ok) ok.click();
          }
          clearAllAuto();
        }, 900);
      }, 600);
    } else {
      clearAllAuto();
    }
  }
  function refresh() { /* no-op */ }

  function scheduleAuto() {
    const path = location.pathname;
    if (path.indexOf('attempt.php') !== -1) {
      let t = getTimer();
      if (!t) {
        const delay = randomDelayMs();
        t = { deadline: Date.now() + delay, delay: delay };
        setTimer(t.deadline, delay);
      }
      const left = t.deadline - Date.now();
      showCountdown(t.deadline);
      if (left > 0) {
        setTimeout(runAuto, left);
      } else {
        setTimeout(runAuto, 800);
      }
    } else if (path.indexOf('summary.php') !== -1) {
      const t = getTimer();
      const left = t ? t.deadline - Date.now() : 0;
      if (left > 0) { showCountdown(t.deadline); setTimeout(runAuto, left); }
      else { setTimeout(runAuto, 600); }
    } else {
      clearAllAuto();
    }
  }

  // Автопрохождение по таймеру: продолжается между страницами теста через sessionStorage.
  // На view.php?mosp_redo=1 расширение само нажимает «Пройти тест заново» и запускает таймер.
  (function initAuto() {
    loadSettings(function () {
      const path = location.pathname;

      if (path.indexOf('view.php') !== -1) {
        try {
          const u = new URL(location.href);
          if (u.searchParams.get('mosp_redo') === '1') {
            sessionStorage.setItem('mosp_batch_active', '1');
            sessionStorage.setItem('mosp_autostart', '1');
            const btn = Array.from(document.querySelectorAll('button,a')).find(function (x) {
              return /Пройти тест заново|Пройти тест/.test(x.textContent || '');
            });
            if (btn) {
              btn.click();
              setTimeout(function () {
                const p = document.getElementById('id_submitbutton');
                if (p) p.click();
              }, 1400);
            }
            return;
          }
        } catch (e) {}
        clearAllAuto();
        return;
      }

      if (path.indexOf('review.php') !== -1) {
        clearAllAuto();
        if (sessionStorage.getItem('mosp_batch_active') === '1') {
          sessionStorage.removeItem('mosp_batch_active');
          setTimeout(function () {
            try { chrome.runtime.sendMessage({ type: 'closeTab' }); } catch (e) {}
          }, 2500);
        }
        return;
      }

      if (path.indexOf('attempt.php') !== -1) {
        if (isAuto()) { setTimeout(scheduleAuto, 500); return; }
        const batch = sessionStorage.getItem('mosp_autostart') === '1';
        if (AUTOSTART || batch) {
          sessionStorage.removeItem('mosp_autostart');
          setAuto(true);
          const delay = randomDelayMs();
          setTimer(Date.now() + delay, delay);
          scheduleAuto();
        }
        return;
      }

      if (isAuto()) { setTimeout(scheduleAuto, 500); }
    });
  })();

  const fab = document.createElement('button');
  fab.id = 'mosp-ans-fab';
  fab.type = 'button';
  fab.textContent = 'Ответы';
  document.body.appendChild(fab);

  const panel = document.createElement('div');
  panel.id = 'mosp-ans-panel';
  document.body.appendChild(panel);

  function render() {
    const ques = Array.from(document.querySelectorAll('.que'));
    if (!ques.length) {
      panel.innerHTML = '<div class="mosp-head"><b>Mospolytech Answers</b><button data-close>✕</button></div><div class="mosp-none">На этой странице нет вопросов теста.</div>';
      bindHead();
      return;
    }
    const isAttempt = location.pathname.indexOf('attempt.php') !== -1;
    const quiz = currentQuiz();
    let html = '<div class="mosp-head"><b>Mospolytech Answers</b>' +
      (isAttempt ? '<button data-auto>' + (isAuto() ? 'Авто: вкл (стоп)' : 'Авто (таймер 7–10 мин)') + '</button>' : '') +
      '<button data-fillall>Заполнить всё</button><button data-close>✕</button></div>';
    if (quiz) html += '<div class="mosp-card"><div class="mosp-meta">Тест по ID: ' + escapeHtml(quiz.id) + ' · ' + escapeHtml(quiz.name) + ' · записей: ' + quiz.items.length + '</div></div>';
    else html += '<div class="mosp-card"><div class="mosp-meta">ID теста в URL не найден в базе — подбор по тексту вопроса</div></div>';
    const matches = [];
    ques.forEach(function (que, i) {
      const qt = qText(que);
      const m = matchForQuestion(qt, quiz);
      matches.push(m);
      html += '<div class="mosp-card" data-i="' + i + '">';
      html += '<div class="mosp-q">Вопрос ' + (i + 1) + ': ' + escapeHtml(qt.slice(0, 220)) + '</div>';
      if (m) {
        html += '<div class="mosp-a">' + escapeHtml(m.item.a || '—') + '</div>';
        html += '<div class="mosp-meta">' + escapeHtml(m.quiz.id + ' · ' + m.quiz.name + ' · совпадение ' + Math.round(m.score * 100) + '%)') + '</div>';
        html += '<div class="mosp-actions"><button class="mosp-primary" data-fill="' + i + '">Заполнить</button><button data-copy="' + i + '">Копировать</button></div>';
      } else {
        html += '<div class="mosp-none" style="padding:0">Ответ в базе не найден</div>';
      }
      html += '</div>';
    });
    panel.innerHTML = html;
    bindHead(matches, ques);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; });
  }

  function bindHead(matches, ques) {
    const close = panel.querySelector('[data-close]');
    if (close) close.addEventListener('click', function () { panel.classList.remove('open'); });
    const autoBtn = panel.querySelector('[data-auto]');
    if (autoBtn) autoBtn.addEventListener('click', function () {
      if (isAuto()) { clearAllAuto(); fab.textContent = 'Ответы'; render(); return; }
      loadSettings(function () {
        setAuto(true);
        if (location.pathname.indexOf('attempt.php') !== -1) {
          const delay = randomDelayMs();
          setTimer(Date.now() + delay, delay);
        }
        render();
        scheduleAuto();
      });
    });
    const fillAll = panel.querySelector('[data-fillall]');
    if (fillAll) fillAll.addEventListener('click', function () {
      (matches || []).forEach(function (m, i) {
        if (m && ques && ques[i]) fillQuestion(ques[i], m.item.a);
      });
    });
    panel.querySelectorAll('[data-fill]').forEach(function (b) {
      b.addEventListener('click', function () {
        const i = Number(b.getAttribute('data-fill'));
        if (matches && matches[i] && ques && ques[i]) fillQuestion(ques[i], matches[i].item.a);
      });
    });
    panel.querySelectorAll('[data-copy]').forEach(function (b) {
      b.addEventListener('click', function () {
        const i = Number(b.getAttribute('data-copy'));
        if (matches && matches[i]) {
          const txt = matches[i].item.a || '';
          if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(function () {});
        }
      });
    });
  }

  fab.addEventListener('click', function () {
    panel.classList.toggle('open');
    if (panel.classList.contains('open')) render();
  });

  // Кнопка в шапке Moodle "Заполнить всё" (если вопросы уже есть на странице)
  window.addEventListener('load', function () { setTimeout(refresh, 500); });
})();
