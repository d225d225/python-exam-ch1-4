(() => {
  const CFG = window.EXAM_CONFIG;
  const QS = window.QUESTIONS;
  const N = QS.length;
  const PER = 5; // 答對一題 5 分（全部測資通過才算答對）
  const KEY = 'pyexam_ch1_4_v1';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const norm = (s) => {
    const ls = String(s).replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
    while (ls.length && ls[ls.length - 1] === '') ls.pop();
    return ls.join('\n');
  };

  // ───────── 狀態（存在 localStorage） ─────────
  let S = JSON.parse(localStorage.getItem(KEY) || 'null');
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));

  // ───────── Python 執行器（Web Worker＋逾時） ─────────
  const Runner = {
    w: null, ready: null, seq: 0, pending: {},
    start() {
      this.w = new Worker('worker.js');
      this.ready = new Promise((res, rej) => {
        this.w.onmessage = (e) => {
          const m = e.data;
          if (m.type === 'ready') { res(); setPy(true); }
          else if (m.type === 'fatal') { rej(m.msg); $('pystatus').textContent = 'Python 載入失敗，請重新整理'; }
          else if (m.type === 'result' && this.pending[m.id]) { this.pending[m.id](m); delete this.pending[m.id]; }
        };
      });
      setPy(false);
    },
    async run(code, input, ms = 3000) {
      await this.ready;
      const id = ++this.seq;
      return new Promise((res) => {
        const t = setTimeout(() => {
          delete this.pending[id];
          this.w.terminate();
          this.start(); // 重新啟動，下一筆測資可以繼續
          res({ out: '', err: '執行逾時（超過 ' + ms / 1000 + ' 秒），可能是無窮迴圈或在等待更多輸入。', timeout: true });
        }, ms);
        this.pending[id] = (m) => { clearTimeout(t); res(m); };
        this.w.postMessage({ id, code, input });
      });
    },
  };
  function setPy(ok) {
    const el = $('pystatus');
    el.textContent = ok ? 'Python 已就緒' : 'Python 載入中…';
    el.classList.toggle('ok', ok);
  }

  // ───────── 登入 ─────────
  $('examTitle').textContent = CFG.TITLE;
  $('durText').textContent = CFG.DURATION_MIN;
  $('qnText').textContent = N;
  document.title = CFG.TITLE;

  async function loadStudents() {
    const sel = $('stuSel');
    if (!CFG.APPS_SCRIPT_URL) return manual();
    try {
      const r = await fetch(CFG.APPS_SCRIPT_URL + '?action=students');
      const d = await r.json();
      sel.innerHTML = '<option value="">— 請選擇 —</option>' + d.students.map((s, i) =>
        `<option value="${i}">${esc(s.cls)} 班 ${esc(s.seat)} 號 ${esc(s.name)}</option>`).join('');
      sel.onchange = () => { $('startBtn').disabled = !sel.value; };
      sel._list = d.students;
    } catch (e) {
      manual();
    }
  }
  function manual() {
    $('pickBox').classList.add('hidden');
    $('manualBox').classList.remove('hidden');
    const chk = () => { $('startBtn').disabled = !($('mCls').value.trim() && $('mSeat').value.trim() && $('mName').value.trim()); };
    ['mCls', 'mSeat', 'mName'].forEach((id) => $(id).addEventListener('input', chk));
  }
  $('startBtn').onclick = () => {
    let stu;
    const sel = $('stuSel');
    if (sel._list && sel.value) stu = sel._list[+sel.value];
    else stu = { cls: $('mCls').value.trim(), seat: $('mSeat').value.trim(), name: $('mName').value.trim() };
    if (!confirm(`確認你是「${stu.cls} 班 ${stu.seat} 號 ${stu.name}」？\n按確定後開始計時 ${CFG.DURATION_MIN} 分鐘。`)) return;
    S = { stu, start: Date.now(), codes: {}, status: {}, cur: 0, submitted: false };
    QS.forEach((q) => { S.codes[q.no] = q.starter || ''; });
    save();
    enterExam();
  };

  // ───────── 考試畫面 ─────────
  let timerId = null;
  function enterExam() {
    $('login').classList.add('hidden');
    $('exam').classList.remove('hidden');
    $('who').textContent = `${S.stu.cls} 班 ${S.stu.seat} 號 ${S.stu.name}`;
    $('qlist').innerHTML = QS.map((q, i) => `<button data-i="${i}">${q.no}</button>`).join('');
    $('qlist').onclick = (e) => { const b = e.target.closest('button'); if (b) show(+b.dataset.i); };
    show(S.cur || 0);
    tick();
    timerId = setInterval(tick, 1000);
  }
  function remainMs() { return S.start + CFG.DURATION_MIN * 60000 - Date.now(); }
  function tick() {
    const r = remainMs();
    if (r <= 0) { $('timer').textContent = '00:00'; clearInterval(timerId); doSubmit(true); return; }
    const m = Math.floor(r / 60000), s = Math.floor(r / 1000) % 60;
    $('timer').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    $('timer').classList.toggle('warn', r < 5 * 60000);
  }
  function paintList() {
    [...$('qlist').children].forEach((b, i) => {
      const q = QS[i];
      b.className = '';
      const st = S.status[q.no];
      if (st === 'pass') b.classList.add('pass');
      else if (st === 'fail') b.classList.add('fail');
      else if ((S.codes[q.no] || '').trim() && S.codes[q.no] !== q.starter) b.classList.add('done');
      if (i === S.cur) b.classList.add('cur');
    });
  }
  function show(i) {
    S.cur = i; save();
    const q = QS[i];
    $('qtitle').textContent = `第 ${q.no} 題　${q.title}`;
    $('qch').textContent = `第 ${q.ch} 章`;
    $('qdesc').textContent = q.desc;
    $('qsamples').innerHTML = q.tests.slice(0, q.samples).map((t, k) => `
      <div class="samples">
        <div><span class="lbl">範例輸入 ${k + 1}</span><pre>${esc(t.in) || '（無）'}</pre></div>
        <div><span class="lbl">範例輸出 ${k + 1}</span><pre>${esc(t.out)}</pre></div>
      </div>`).join('');
    $('editor').value = S.codes[q.no] || '';
    $('results').innerHTML = '';
    $('prevBtn').disabled = i === 0;
    $('nextBtn').disabled = i === N - 1;
    paintList();
    window.scrollTo(0, 0);
  }
  $('prevBtn').onclick = () => show(S.cur - 1);
  $('nextBtn').onclick = () => show(S.cur + 1);
  $('resetBtn').onclick = () => {
    const q = QS[S.cur];
    if (!confirm('確定要清除本題程式，還原成初始內容？')) return;
    S.codes[q.no] = q.starter || ''; delete S.status[q.no]; save(); show(S.cur);
  };

  // 編輯器：Tab 縮排、自動縮排
  const ed = $('editor');
  ed.addEventListener('input', () => {
    const q = QS[S.cur];
    S.codes[q.no] = ed.value; delete S.status[q.no]; save(); paintList();
  });
  ed.addEventListener('keydown', (e) => {
    const v = ed.value, a = ed.selectionStart, b = ed.selectionEnd;
    const ls = v.lastIndexOf('\n', a - 1) + 1;
    const set = (nv, na, nb) => { ed.value = nv; ed.selectionStart = na; ed.selectionEnd = nb; ed.dispatchEvent(new Event('input')); };
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      if (a === b) set(v.slice(0, a) + '    ' + v.slice(b), a + 4, a + 4);
      else {
        const blk = v.slice(ls, b).replace(/^/gm, '    ');
        set(v.slice(0, ls) + blk + v.slice(b), a + 4, ls + blk.length);
      }
    } else if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      const blk = v.slice(ls, b);
      const nb = blk.replace(/^ {1,4}/gm, '');
      const firstCut = (blk.match(/^ {1,4}/) || [''])[0].length;
      set(v.slice(0, ls) + nb + v.slice(b), Math.max(ls, a - firstCut), ls + nb.length);
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      const line = v.slice(ls, a);
      let ind = (line.match(/^\s*/) || [''])[0];
      if (/:\s*(#.*)?$/.test(line)) ind += '    ';
      set(v.slice(0, a) + '\n' + ind + v.slice(b), a + 1 + ind.length, a + 1 + ind.length);
    }
  });

  // 執行範例測試
  $('runBtn').onclick = async () => {
    const q = QS[S.cur], code = ed.value;
    $('runBtn').disabled = true;
    $('results').innerHTML = '<p>執行中…</p>';
    const html = []; let allOk = true;
    for (let k = 0; k < q.samples; k++) {
      const t = q.tests[k];
      const r = await Runner.run(code, t.in);
      const ok = !r.timeout && norm(r.out) === t.out;
      allOk = allOk && ok;
      html.push(`<div class="res ${ok ? 'ok' : 'bad'}">
        <div class="lbl">範例 ${k + 1}：${ok ? '✔ 正確' : '✘ 不正確'}</div>
        <div class="grid">
          <div><span class="lbl">輸入</span><pre>${esc(t.in) || '（無）'}</pre></div>
          <div><span class="lbl">你的輸出</span><pre>${esc(r.out)}</pre></div>
          <div><span class="lbl">正確輸出</span><pre>${esc(t.out)}</pre></div>
        </div>
        ${r.err ? `<div class="lbl" style="margin-top:6px">錯誤訊息</div><pre>${esc(r.err)}</pre>` : ''}
      </div>`);
    }
    if (QS[S.cur] !== q) return;
    S.status[q.no] = allOk ? 'pass' : 'fail'; save(); paintList();
    $('results').innerHTML = (allOk ? '<p><b>範例全部正確！</b>交卷時還會用其他測資批改，請確認程式對各種輸入都正確。</p>' : '') + html.join('');
    $('runBtn').disabled = false;
  };

  // ───────── 交卷與批改 ─────────
  $('submitBtn').onclick = () => {
    const undone = QS.filter((q) => !(S.codes[q.no] || '').trim() || S.codes[q.no] === q.starter).length;
    if (!confirm(`確定要交卷嗎？${undone ? `\n還有 ${undone} 題沒有作答。` : ''}\n交卷後就不能再修改。`)) return;
    doSubmit(false);
  };
  let submitting = false;
  async function doSubmit(auto) {
    if (submitting || S.submitted) return;
    submitting = true;
    clearInterval(timerId);
    $('overlay').classList.remove('hidden');
    const ov = $('overlayText');
    ov.textContent = (auto ? '時間到，自動交卷。' : '') + '批改中，請稍候…';
    const detail = [];
    for (const q of QS) {
      const code = S.codes[q.no] || '';
      let pass = 0;
      if (code.trim() && code !== q.starter) {
        for (const t of q.tests) {
          const r = await Runner.run(code, t.in);
          if (!r.timeout && norm(r.out) === t.out) pass++;
        }
      }
      detail.push({ no: q.no, ch: q.ch, title: q.title, pass, total: q.tests.length, score: pass === q.tests.length ? PER : 0 });
      ov.textContent = `批改中… 第 ${q.no} / ${N} 題`;
    }
    const score = detail.reduce((s, d) => s + d.score, 0);
    S.submitted = true;
    S.result = { score, detail, submittedAt: Date.now(), auto };
    S.sent = false;
    save();
    $('overlay').classList.add('hidden');
    showDone();
    send();
  }

  function payload() {
    return {
      cls: S.stu.cls, seat: S.stu.seat, name: S.stu.name,
      score: S.result.score, auto: S.result.auto,
      startedAt: new Date(S.start).toISOString(),
      submittedAt: new Date(S.result.submittedAt).toISOString(),
      durationSec: Math.round((S.result.submittedAt - S.start) / 1000),
      detail: S.result.detail.map((d) => ({ no: d.no, pass: d.pass, total: d.total, score: d.score })),
      codes: S.codes,
    };
  }
  async function send() {
    const st = $('sendStatus');
    if (S.sent) { st.innerHTML = '<b>✔ 成績已上傳給老師。</b>'; return; }
    if (!CFG.APPS_SCRIPT_URL) { st.innerHTML = '<b>（尚未設定成績上傳網址，請按「下載作答檔」交給老師）</b>'; return; }
    st.textContent = '成績上傳中…';
    $('resendBtn').classList.add('hidden');
    try {
      const r = await fetch(CFG.APPS_SCRIPT_URL, { method: 'POST', body: JSON.stringify(payload()) });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || '上傳失敗');
      S.sent = true; save();
      st.innerHTML = '<b>✔ 成績已上傳給老師。</b>';
    } catch (e) {
      st.innerHTML = '<b>✘ 上傳失敗，請按「重新上傳成績」，或舉手告訴老師。</b>';
      $('resendBtn').classList.remove('hidden');
    }
  }
  $('resendBtn').onclick = send;
  $('dlBtn').onclick = () => {
    const blob = new Blob([JSON.stringify(payload(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${S.stu.cls}_${S.stu.seat}_${S.stu.name}_python考試.json`;
    a.click();
  };
  $('nextStuBtn').onclick = () => {
    if (!S.sent && !confirm('成績還沒有上傳成功，確定要清除嗎？（建議先下載作答檔）')) return;
    if (prompt('請老師輸入確認碼（預設 0000）') !== '0000') return;
    localStorage.removeItem(KEY); location.reload();
  };

  function showDone() {
    $('login').classList.add('hidden');
    $('exam').classList.add('hidden');
    $('done').classList.remove('hidden');
    $('doneWho').textContent = `${S.stu.cls} 班 ${S.stu.seat} 號 ${S.stu.name}`;
    $('bigscore').textContent = S.result.score;
    $('rightCnt').textContent = S.result.detail.filter((d) => d.score > 0).length;
    $('totalCnt').textContent = S.result.detail.length;
    $('scoreTable').innerHTML = '<tr><th>題號</th><th>章</th><th>題目</th><th>通過測資</th><th>結果</th><th>得分</th></tr>' +
      S.result.detail.map((d) => `<tr class="${d.pass === d.total ? 'full' : d.pass === 0 ? 'zero' : ''}">
        <td>${d.no}</td><td>${d.ch}</td><td>${esc(d.title)}</td><td>${d.pass} / ${d.total}</td><td>${d.score > 0 ? '✔ 答對' : '✘ 答錯'}</td><td>${d.score}</td></tr>`).join('');
  }

  // ───────── 啟動 ─────────
  window.addEventListener('beforeunload', (e) => { if (S && !S.submitted) { e.preventDefault(); e.returnValue = ''; } });
  if (S && S.submitted) { showDone(); send(); }
  else if (S) { Runner.start(); enterExam(); }
  else { Runner.start(); loadStudents(); }
})();
