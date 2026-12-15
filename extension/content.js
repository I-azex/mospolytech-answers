(function () {
  'use strict';
  if (window.top !== window) return;
  if (document.getElementById('mosp-ans-fab')) return;

  const DB = window.MOSP_ANSWERS || [];

  function norm(s) {
    return (s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').replace(/\s+/g, ' ').trim();
  }
  function tokens(s) {
    return norm(s).split(' ').filter(function (w) { return w.length > 1; });
  }
  function score(q, item) {
    const a = norm(q), b = norm(item.q);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.indexOf(b) !== -1 || b.indexOf(a) !== -1) return 0.97;
    const ta = new Set(tokens(q)), tb = new Set(tokens(item.q));
    let inter = 0;
    tb.forEach(function (t) { if (ta.has(t)) inter++; });
    const denom = Math.max(Math.min(ta.size, tb.size), 1);
    return inter / denom;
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
      const inputs = Array.from(que.querySelectorAll('input[type=radio],input[type=checkbox]'));
      let any = false;
      inputs.forEach(function (inp) {
        const lab = document.getElementById(inp.id + '_label') || inp.closest('label');
        const lt = norm(lab ? lab.innerText : inp.value);
        const hit = parts.some(function (p) { const pn = norm(p); return pn && (lt === pn || lt.indexOf(pn) !== -1 || pn.indexOf(lt) !== -1); });
        if (type === 'multichoice' && inp.type === 'checkbox') {
          if (inp.checked !== hit) { inp.click(); any = true; }
        } else if (hit && !inp.checked) { inp.click(); any = true; }
      });
      return any || true;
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
      const trs = Array.from(que.querySelectorAll('tr'));
      let any = false;
      trs.forEach(function (tr) {
        const leftCell = tr.querySelector('td.text');
        if (!leftCell) return;
        const sel = tr.querySelector('select');
        if (!sel) return;
        let left = norm(leftCell.innerText);
        const img = leftCell.querySelector('img');
        if (!left && img) left = norm((img.src.match(/([^\/]+)$/) || [])[1] || '');
        const part = parts.find(function (p) {
          const m = p.match(/^(.+?)\s*->\s*(.+)$/);
          if (!m) return false;
          const l = norm(m[1]);
          return l === left || (left && l.indexOf(left) !== -1) || (l && left.indexOf(l) !== -1);
        });
        if (!part) return;
        const m = part.match(/^(.+?)\s*->\s*(.+)$/);
        const want = norm(m[2]);
        const opt = Array.from(sel.options).find(function (o) { return norm(o.textContent) === want; }) ||
          Array.from(sel.options).find(function (o) { return norm(o.textContent).indexOf(want) !== -1; });
        if (opt) { sel.value = opt.value; fire(sel, 'change'); any = true; }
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
      let any = false;
      parts.forEach(function (p) {
        const m = p.match(/^p(\d+)\s*=\s*(.+)$/i);
        if (!m) return;
        const pn = m[1], want = norm(m[2]);
        let num = null;
        Array.from(que.querySelectorAll('.draghome')).forEach(function (c) {
          if (num || /dragplaceholder/.test(c.className)) return;
          const cm = c.className.match(/choice(\d+)/);
          if (cm && norm(c.innerText) === want) num = cm[1];
        });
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

  function refresh() { /* no-op */ }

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
    let html = '<div class="mosp-head"><b>Mospolytech Answers</b><button data-fillall>Заполнить всё</button><button data-close>✕</button></div>';
    const matches = [];
    ques.forEach(function (que, i) {
      const qt = qText(que);
      const m = bestMatch(qt);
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
