// Screens for the past-paper generator: Generate · Saved sheets · Check tags · Papers on this tablet
import * as qb from './qbank.js';
import * as store from './store.js';
import { LEVELS, baseOf } from './syllabus.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let ctx = null, root = null, tab = 'gen', state = null;
const BASES = [['ol', 'O Level / IGCSE'], ['as', 'AS Level'], ['a2', 'A2 Level']];
const batchesOf = base => LEVELS.filter(l => baseOf(l.id) === base);
const fmtDate = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

// keyword chips: tap once to require a word, again to leave it out, again to clear
const splitT = t => (t || '').split(/[,;]+/).map(x => x.trim()).filter(Boolean);
function chips(box, words, get, set) {
  const kw = splitT(get().kw).map(x => x.toLowerCase()), ex = splitT(get().ex).map(x => x.toLowerCase());
  box.innerHTML = words.length ? words.map(o => { const st = kw.includes(o.w) ? 'in' : ex.includes(o.w) ? 'out' : ''; return `<button type="button" class="kwchip ${st}" data-w="${esc(o.w)}">${st === 'in' ? '+ ' : st === 'out' ? '− ' : ''}${esc(o.w)}<em>${o.n}</em></button>`; }).join('') : '<span class="help">No keyword ideas for this choice.</span>';
  box.onclick = e => {
    const b = e.target.closest('[data-w]'); if (!b) return;
    const w = b.dataset.w; let k = splitT(get().kw), x = splitT(get().ex);
    const ink = k.some(v => v.toLowerCase() === w), inx = x.some(v => v.toLowerCase() === w);
    k = k.filter(v => v.toLowerCase() !== w); x = x.filter(v => v.toLowerCase() !== w);
    if (!ink && !inx) k.push(w); else if (ink) x.push(w);
    set(k.join(', '), x.join(', '));
  };
}
export function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

export async function open(o) {
  ctx = o; qb.init({ toast: o.toast });
  const lvl = o.level || 'ol', base = baseOf(lvl);
  state = state && state.base === base ? state : { base, batch: lvl, type: 'practice', topics: new Set(), papers: new Set(), keywords: '', kwAll: true, years: null, series: null, count: 10, secondary: false, title: '' };
  if (o.level) state.batch = o.level;
  if (!root) { root = document.createElement('section'); root.id = 'qb'; root.setAttribute('aria-label', 'Past paper questions'); document.body.appendChild(root); }
  root.hidden = false; document.body.classList.add('qbopen');
  autoDrive();
  try { await qb.index(); } catch (e) { root.innerHTML = `<div class="libwrap"><p class="empty">The question index could not be loaded. Connect to the internet once so the app can save it, then it works offline.</p><button class="ghost" id="qbX">Close</button></div>`; root.querySelector('#qbX').onclick = close; return; }
  render();
}
// first time on a device: copy the papers from Google Drive without being asked
let autoTried = false;
async function autoDrive() {
  if (autoTried || !navigator.onLine) return; autoTried = true;
  try {
    const r = await qb.importFromDrive(t => { const b = document.getElementById('qbDriveMsg') || Object.assign(document.createElement('div'), { id: 'qbDriveMsg', className: 'qbdrive' }); b.textContent = t; if (!b.isConnected) document.body.appendChild(b); });
    if (r.ok) { ctx.toast(`${r.ok} past papers copied from your Google Drive`); if (root && !root.hidden) render(); }
  } catch (e) { console.warn('drive papers', e); }
  const b = document.getElementById('qbDriveMsg'); if (b) b.remove();
}
export function close() { if (root) root.hidden = true; document.body.classList.remove('qbopen'); }

async function render() {
  root.innerHTML = `<div class="libwrap">
    <div class="libtop"><img alt="CSwithSR" src="icons/logo.png"><div class="libtitle"><h1>Past paper questions</h1><p>Practice sheets and tests from Cambridge past papers, with mark schemes</p></div>
      <div class="libactions"><button class="ghost" id="qbClose">Back to topics</button></div></div>
    <div class="tabs" role="tablist">${[['gen', 'Make a sheet'], ['saved', 'Saved sheets'], ['check', 'Check tags'], ['papers', 'Papers on this device']].map(([k, t]) => `<button role="tab" data-t="${k}" aria-selected="${tab === k}">${t}</button>`).join('')}</div>
    <div id="qbBody"></div></div>`;
  root.querySelector('#qbClose').onclick = close;
  root.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; render(); });
  const body = root.querySelector('#qbBody');
  if (tab === 'gen') return renderGen(body);
  if (tab === 'saved') return renderSaved(body);
  if (tab === 'check') return renderCheck(body);
  return renderPapers(body);
}

/* ---------------- make a sheet ---------------- */
async function renderGen(body) {
  const B = await qb.bank(), have = await qb.papersHave();
  const leavesLv = B.leaves.filter(L => L.lv === state.base && !L.off);
  const years = [...new Set(leavesLv.map(L => L.yr))].sort((a, b) => b - a);
  if (!state.years) state.years = new Set(years);
  if (!state.series) state.series = new Set(['m', 's', 'w']);
  const T = qb.topicsOf(state.base), L0 = LEVELS.find(l => l.id === state.base);
  const cnt = {}, ver = {}; for (const L of leavesLv) { const t = L.tags[0]; if (!t) continue; cnt[t] = (cnt[t] || 0) + 1; if (L.v) ver[t] = (ver[t] || 0) + 1; }
  const needPapers = new Set(leavesLv.flatMap(L => [L.code, L.P.ms].filter(Boolean)));
  const missing = [...needPapers].filter(c => !have.has(c)).length;
  body.innerHTML = `
  <div class="qbgrid">
    <div class="qbcol">
      <div class="qbcard">
        <div class="seg">${BASES.map(([k, t]) => `<button data-b="${k}" class="${state.base === k ? 'primary' : 'ghost'}">${t}</button>`).join('')}</div>
        <label class="qbl">Class (questions already used by this class are not repeated)
          <select id="qbBatch">${batchesOf(state.base).map(l => `<option value="${l.id}" ${l.id === state.batch ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
        <div class="seg">${[['practice', 'Practice sheet'], ['test', 'Test']].map(([k, t]) => `<button data-ty="${k}" class="${state.type === k ? 'primary' : 'ghost'}">${t}</button>`).join('')}</div>
        <p class="help" id="qbTyHelp">${state.type === 'test' ? 'Tests show no sources and use only questions whose tags have been checked.' : 'Every question shows its paper, series and question number underneath.'}</p>
        ${missing ? `<p class="warnline">${missing} of ${needPapers.size} ${L0.name} papers are not on this device yet. <button class="mini" id="qbGoPapers">Get them</button></p>` : ''}
      </div>
      <div class="qbcard">
        <h3>What to include</h3>
        <p class="help">Tick papers, chapters or sub-topics. Nothing ticked means the whole subject.</p>
        <div id="qbTree" class="qbtree"></div>
        <label class="tog"><input type="checkbox" id="qbSec" ${state.secondary ? 'checked' : ''}> Also include parts where the topic is the second tag</label>
      </div>
    </div>
    <div class="qbcol">
      <div class="qbcard">
        <label class="qbl">Keywords (optional, separate with commas)<input id="qbKw" placeholder="e.g. two's complement, overflow" value="${esc(state.keywords)}"></label>
        <label class="qbl">Leave out questions with (optional)<input id="qbEx" placeholder="e.g. 2d, file" value="${esc(state.exclude || '')}"></label>
        <div class="qbl">Keyword ideas <span class="help">(tap: <b>+</b> include, tap again: <b>−</b> leave out)</span></div><div class="kwchips" id="qbChips"></div>
        <p class="help">Tip: <b>1d</b> finds one-dimensional array questions, <b>2d</b> two-dimensional ones. Keywords <b>1d</b> with leave out <b>2d</b> gives only 1D arrays.</p>
        <div class="seg sm">${[[true, 'Match all'], [false, 'Match any']].map(([k, t]) => `<button data-kw="${k}" class="${state.kwAll === k ? 'primary' : 'ghost'}">${t}</button>`).join('')}</div>
        <div class="qbl">Years</div><div class="chipsel" id="qbYears">${years.map(y => `<button data-y="${y}" class="${state.years.has(y) ? 'on' : ''}">${y}</button>`).join('')}</div>
        <div class="qbl">Series</div><div class="chipsel" id="qbSer">${[['m', 'Feb/March'], ['s', 'May/June'], ['w', 'Oct/Nov']].map(([k, t]) => `<button data-s="${k}" class="${state.series.has(k) ? 'on' : ''}">${t}</button>`).join('')}</div>
        <label class="qbl">Number of questions<input id="qbCount" type="number" min="1" max="80" value="${state.count}"></label>
        <label class="qbl">Title (optional)<input id="qbTitle" placeholder="Made from your choices if left empty" value="${esc(state.title)}"></label>
        <p class="qbstat" id="qbStat">…</p>
        <button class="primary big" id="qbGo">Make ${state.type === 'test' ? 'test' : 'practice sheet'}</button>
        <div id="qbOut"></div>
      </div>
    </div>
  </div>`;
  const q = s => body.querySelector(s);
  // topic tree
  const tree = q('#qbTree');
  for (const p of L0.papers) {
    const pd = document.createElement('div'); pd.className = 'qbpaper';
    const pTopics = T.filter(t => t.paper === p);
    pd.innerHTML = `<label class="tog strong"><input type="checkbox" data-paper="${p.id}"> ${esc(p.name)}</label>`;
    for (const ch of p.chapters) {
      const tps = pTopics.filter(t => t.ch === ch); if (!tps.length) continue;
      const det = document.createElement('details'); det.className = 'qbch';
      det.open = tps.some(t => state.topics.has(t.name));
      det.innerHTML = `<summary><input type="checkbox" data-ch="${ch.n}"> <b>${esc(ch.label || String(ch.n).padStart(2, '0'))}</b> ${esc(ch.name)}</summary>` +
        tps.map(t => `<label class="tog"><input type="checkbox" data-tp="${esc(t.name)}" ${state.topics.has(t.name) ? 'checked' : ''}> <span>${esc(t.name)}</span><em>${cnt[t.name] || 0}${state.type === 'test' ? ' · ' + (ver[t.name] || 0) + ' checked' : ''}</em></label>`).join('');
      pd.appendChild(det);
    }
    tree.appendChild(pd);
  }
  const syncBoxes = () => {
    tree.querySelectorAll('[data-ch]').forEach(cb => { const tps = [...cb.closest('details').querySelectorAll('[data-tp]')]; const n = tps.filter(x => x.checked).length; cb.checked = n === tps.length && n > 0; cb.indeterminate = n > 0 && n < tps.length; });
    tree.querySelectorAll('[data-paper]').forEach(cb => { const tps = [...cb.closest('.qbpaper').querySelectorAll('[data-tp]')]; const n = tps.filter(x => x.checked).length; cb.checked = n === tps.length && n > 0; cb.indeterminate = n > 0 && n < tps.length; });
  };
  tree.addEventListener('click', e => { if (e.target.matches('summary input')) e.stopPropagation(); }, true);
  tree.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.tp) { t.checked ? state.topics.add(t.dataset.tp) : state.topics.delete(t.dataset.tp); }
    else if (t.dataset.ch || t.dataset.paper) {
      const scope = t.dataset.ch ? t.closest('details') : t.closest('.qbpaper');
      scope.querySelectorAll('[data-tp]').forEach(x => { x.checked = t.checked; t.checked ? state.topics.add(x.dataset.tp) : state.topics.delete(x.dataset.tp); });
    }
    syncBoxes(); stat();
  });
  syncBoxes();
  body.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { if (state.base !== b.dataset.b) { state = { ...state, base: b.dataset.b, batch: batchesOf(b.dataset.b)[0].id, topics: new Set(), years: null }; } renderGen(body); });
  body.querySelectorAll('[data-ty]').forEach(b => b.onclick = () => { state.type = b.dataset.ty; renderGen(body); });
  body.querySelectorAll('[data-kw]').forEach(b => b.onclick = () => { state.kwAll = b.dataset.kw === 'true'; renderGen(body); });
  q('#qbBatch').onchange = e => { state.batch = e.target.value; stat(); };
  q('#qbSec').onchange = e => { state.secondary = e.target.checked; stat(); };
  q('#qbKw').oninput = e => { state.keywords = e.target.value; stat(); };
  q('#qbEx').oninput = e => { state.exclude = e.target.value; stat(); };
  const drawChips = () => chips(q('#qbChips'), qb.suggestWords(B, { ...filters(), keywords: '', exclude: '' }, 24), () => ({ kw: state.keywords, ex: state.exclude }), (k, x) => { state.keywords = k; state.exclude = x; q('#qbKw').value = k; q('#qbEx').value = x; drawChips(); stat(); });
  drawChips();
  tree.addEventListener('change', () => drawChips());
  q('#qbYears').addEventListener('click', () => drawChips()); q('#qbSer').addEventListener('click', () => drawChips());
  q('#qbCount').oninput = e => { state.count = Math.max(1, Math.min(80, +e.target.value || 1)); stat(); };
  q('#qbTitle').oninput = e => { state.title = e.target.value; };
  q('#qbYears').onclick = e => { const y = +e.target.dataset.y; if (!y) return; state.years.has(y) ? state.years.delete(y) : state.years.add(y); e.target.classList.toggle('on'); stat(); };
  q('#qbSer').onclick = e => { const s = e.target.dataset.s; if (!s) return; state.series.has(s) ? state.series.delete(s) : state.series.add(s); e.target.classList.toggle('on'); stat(); };
  const gp = q('#qbGoPapers'); if (gp) gp.onclick = () => { tab = 'papers'; render(); };
  let st = 0;
  async function stat() {
    const my = ++st, f = filters(), B2 = await qb.bank(), cand = qb.filterLeaves(B2, f), used = await qb.history(f.batch, f.type);
    if (my !== st) return;
    const fresh = cand.filter(L => !used[L.key]).length, marks = cand.reduce((a, L) => a + L.m, 0);
    const bn = (LEVELS.find(l => l.id === f.batch) || {}).name || '';
    q('#qbStat').innerHTML = `<b>${cand.length}</b> questions match (${marks} marks) · <b>${fresh}</b> not used yet in ${f.type === 'test' ? 'tests' : 'practice sheets'} for ${esc(bn)}` +
      (cand.length - fresh ? ` · <button class="mini" id="qbReset">Reset this history</button>` : '');
    const rs = q('#qbReset'); if (rs) rs.onclick = async () => { if (!rs.dataset.sure) { rs.dataset.sure = 1; rs.textContent = `Forget the ${cand.length - fresh > 1 ? 'questions' : 'question'} used for ${bn}?`; return; } await qb.resetHistory(f.batch, f.type); ctx.toast('History cleared for ' + bn); stat(); };
  }
  stat();
  q('#qbGo').onclick = () => run(q('#qbOut'), filters(), false);
}
function filters() {
  return { lv: state.base, batch: state.batch, type: state.type, topics: [...state.topics], papers: [], keywords: state.keywords, exclude: state.exclude || '', kwAll: state.kwAll, years: [...state.years], series: [...state.series], count: state.count, secondary: state.secondary, title: state.title.trim() };
}
// make the sheet and show what to do with it
export async function run(out, f, reuse, after) {
  out.innerHTML = `<div class="prog"><b style="width:0%"></b></div><p class="help">Choosing questions…</p>`;
  const bar = out.querySelector('.prog b'), msg = out.querySelector('.help');
  try {
    const r = await qb.generate(f, reuse, (i, n) => { bar.style.width = Math.round(100 * i / n) + '%'; msg.textContent = `Building the sheet… ${i} of ${n}`; });
    if (r.empty) { out.innerHTML = `<p class="warnline">No ${f.type === 'test' ? 'checked ' : ''}questions match these choices.${f.type === 'test' ? ' Tests use only questions whose tags were checked: use “Check tags”, or make a practice sheet.' : ''}</p>`; return null; }
    if (r.lack && !f._driveTried) { msg.textContent = 'Copying the papers needed from Google Drive…'; try { const d = await qb.importFromDrive(t => msg.textContent = t); if (d.ok) return run(out, { ...f, _driveTried: true }, reuse, after); } catch (e) {} }
    if (r.lack) { out.innerHTML = `<p class="warnline">${r.lack.length} paper${r.lack.length > 1 ? 's are' : ' is'} needed but not on this device: ${r.lack.slice(0, 6).map(esc).join(', ')}${r.lack.length > 6 ? '…' : ''}</p><button class="ghost" id="qbAdd">Add papers</button>`; out.querySelector('#qbAdd').onclick = () => { tab = 'papers'; if (root && !root.hidden) render(); else ctx.openPapers && ctx.openPapers(); }; return null; }
    if (r.needReuse) {
      out.innerHTML = `<p class="warnline">Only <b>${r.available}</b> unused question${r.available === 1 ? '' : 's'} left for this choice (you asked for ${f.count}). ${r.usedMatch} were used before for this class.</p>
        <div class="row"><button class="primary" id="qbReuse">Reuse the oldest ones to make ${f.count}</button>${r.available ? `<button class="ghost" id="qbShort">Make it with ${r.available}</button>` : ''}</div>`;
      out.querySelector('#qbReuse').onclick = () => run(out, f, true, after);
      const sh = out.querySelector('#qbShort'); if (sh) sh.onclick = () => run(out, { ...f, allowShort: true }, false, after);
      return null;
    }
    showResult(out, r.meta, r.qBlob, r.mBlob);
    after && after(r);
    return r;
  } catch (e) {
    console.warn(e);
    out.innerHTML = `<p class="warnline">${e.missing ? 'Paper ' + esc(e.missing) + ' is not on this device. Add it under “Papers on this device”.' : 'Something went wrong while making the sheet: ' + esc(e.message || e)}</p>`;
    return null;
  }
}
function showResult(out, meta, qBlob, mBlob) {
  out.innerHTML = `<div class="qbres"><strong>${esc(meta.title)}</strong><span>${meta.count} questions · ${meta.marks} marks · saved under Saved sheets</span>
    <div class="row"><button class="primary" data-a="qd">Download questions</button><button class="ghost" data-a="md">Download mark scheme</button></div>
    <div class="row"><button class="ghost" data-a="qb">Open questions on a board</button><button class="ghost" data-a="mb">Open mark scheme on a board</button></div></div>`;
  out.querySelector('[data-a=qd]').onclick = () => download(qBlob, qb.fileName(meta, 'q'));
  out.querySelector('[data-a=md]').onclick = () => download(mBlob, qb.fileName(meta, 'm'));
  out.querySelector('[data-a=qb]').onclick = () => { close(); ctx.openOnBoard(new File([qBlob], qb.fileName(meta, 'q'), { type: 'application/pdf' })); };
  out.querySelector('[data-a=mb]').onclick = () => { close(); ctx.openOnBoard(new File([mBlob], qb.fileName(meta, 'm'), { type: 'application/pdf' })); };
}

/* ---------------- saved sheets ---------------- */
async function renderSaved(body) {
  const list = await qb.sheets();
  if (!list.length) { body.innerHTML = '<p class="empty">No sheets yet. Make one under “Make a sheet”, or tap the question button on a board.</p>'; return; }
  const tree = {};
  for (const m of list) { const b = (LEVELS.find(l => l.id === m.batch) || { name: m.batch }).name, t = m.type === 'test' ? 'Tests' : 'Practice sheets'; ((tree[b] = tree[b] || {})[t] = tree[b][t] || {}); (tree[b][t][m.chapter] = tree[b][t][m.chapter] || []).push(m); }
  body.innerHTML = '';
  for (const [b, types] of Object.entries(tree)) {
    const sec = document.createElement('section'); sec.className = 'paper'; sec.innerHTML = `<h2>${esc(b)}</h2>`;
    for (const [t, chs] of Object.entries(types)) {
      const h = document.createElement('h3'); h.className = 'qbh3'; h.textContent = t; sec.appendChild(h);
      for (const [c, ms] of Object.entries(chs).sort()) {
        const det = document.createElement('details'); det.className = 'qbch'; det.open = true;
        det.innerHTML = `<summary><b>${esc(c)}</b> <em>${ms.length}</em></summary>`;
        for (const m of ms) {
          const row = document.createElement('div'); row.className = 'recrow';
          row.innerHTML = `<div class="info"><strong>${esc(m.title)}</strong><span>${fmtDate(m.created)} · ${m.count} questions · ${m.marks} marks</span></div><div class="acts">
            <button class="ghost" data-a="q">Questions</button><button class="ghost" data-a="m">Mark scheme</button><button class="ghost" data-a="b">On board</button><button class="ghost danger" data-a="x">Delete</button></div>`;
          const get = async w => { const bl = await qb.sheetBlob(m.id, w); if (!bl) ctx.toast('This file is missing on this device.'); return bl; };
          row.querySelector('[data-a=q]').onclick = async () => { const bl = await get('q'); bl && download(bl, qb.fileName(m, 'q')); };
          row.querySelector('[data-a=m]').onclick = async () => { const bl = await get('m'); bl && download(bl, qb.fileName(m, 'm')); };
          row.querySelector('[data-a=b]').onclick = async () => { const bl = await get('q'); if (bl) { close(); ctx.openOnBoard(new File([bl], qb.fileName(m, 'q'), { type: 'application/pdf' })); } };
          const x = row.querySelector('[data-a=x]');
          x.onclick = async () => { if (!x.dataset.sure) { x.dataset.sure = 1; x.textContent = 'Delete? (questions stay marked as used)'; return; } await qb.deleteSheet(m.id); renderSaved(body); };
          det.appendChild(row);
        }
        sec.appendChild(det);
      }
    }
    body.appendChild(sec);
  }
}

/* ---------------- check tags ---------------- */
let chk = { base: null, topic: '', only: 'todo', page: 0 };
async function renderCheck(body) {
  const B = await qb.bank(), have = await qb.papersHave();
  chk.base = chk.base || state.base;
  const T = qb.topicsOf(chk.base);
  if (!T.find(t => t.name === chk.topic)) { const todo = new Set(B.leaves.filter(L => L.lv === chk.base && !L.v && !L.off).map(L => L.tags[0])); chk.topic = (T.find(t => todo.has(t.name)) || T[0]).name; }
  const all = B.leaves.filter(L => L.lv === chk.base && L.tags[0] === chk.topic);
  const list = all.filter(L => chk.only === 'all' || (chk.only === 'todo' ? !L.v && !L.off : L.off));
  const nv = all.filter(L => L.v).length;
  body.innerHTML = `<div class="qbcard"><div class="seg">${BASES.map(([k, t]) => `<button data-b="${k}" class="${chk.base === k ? 'primary' : 'ghost'}">${t}</button>`).join('')}</div>
    <label class="qbl">Sub-topic<select id="ckT">${T.map(t => `<option ${t.name === chk.topic ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
    <div class="seg sm">${[['todo', 'Not checked yet'], ['all', 'All'], ['off', 'Hidden']].map(([k, t]) => `<button data-o="${k}" class="${chk.only === k ? 'primary' : 'ghost'}">${t}</button>`).join('')}</div>
    <p class="help">${all.length} questions tagged here · ${nv} checked. Checked questions can go into tests. “Wrong topic” moves a question; “Bad cut” hides it from every sheet.</p>
    ${list.length ? `<button class="ghost" id="ckAll">Mark the ${Math.min(6, list.length - chk.page * 6)} shown below as right</button>` : ''}</div><div id="ckList" class="cklist"></div><div class="row" id="ckNav"></div>`;
  const q = s => body.querySelector(s);
  body.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { chk.base = b.dataset.b; chk.topic = ''; chk.page = 0; renderCheck(body); });
  body.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { chk.only = b.dataset.o; chk.page = 0; renderCheck(body); });
  q('#ckT').onchange = e => { chk.topic = e.target.value; chk.page = 0; renderCheck(body); };
  const pageItems = list.slice(chk.page * 6, chk.page * 6 + 6), box = q('#ckList');
  if (!list.length) box.innerHTML = '<p class="empty">Nothing here.</p>';
  const ca = q('#ckAll'); if (ca) ca.onclick = async () => { for (const L of pageItems) await qb.setFix(L.key, { v: 1, t: L.tags }); ctx.toast('Marked as right'); renderCheck(body); };
  for (const L of pageItems) {
    const card = document.createElement('div'); card.className = 'ckcard';
    card.innerHTML = `<div class="ckmeta"><b>${esc(qb.paperRef(L.code))} · ${esc(qb.partRef(L.id))}</b> · ${L.m} mark${L.m === 1 ? '' : 's'} · ${esc(L.tags.join(' + '))}${L.v ? ' · <span class="ok">checked</span>' : ''}${L.it.chk ? ' · <span class="bad">' + esc(L.it.chk) + '</span>' : ''}</div>
      <div class="ckimg">${have.has(L.code) ? 'Loading…' : 'Add this paper to see the question.'}</div>
      <div class="row"><button class="ghost" data-a="ok">Right ✓</button><select data-a="mv"><option value="">Wrong topic, move to…</option>${T.map(t => `<option>${esc(t.name)}</option>`).join('')}</select><button class="ghost danger" data-a="off">${L.off ? 'Show again' : 'Bad cut, hide'}</button></div>`;
    card.querySelector('[data-a=ok]').onclick = async () => { await qb.setFix(L.key, { v: 1, t: L.tags, off: false }); card.remove(); ctx.toast('Checked'); };
    card.querySelector('[data-a=mv]').onchange = async e => { if (!e.target.value) return; await qb.setFix(L.key, { v: 1, t: [e.target.value] }); card.remove(); ctx.toast('Moved to ' + e.target.value); };
    card.querySelector('[data-a=off]').onclick = async () => { await qb.setFix(L.key, { off: !L.off }); card.remove(); };
    box.appendChild(card);
    if (have.has(L.code)) qb.previewCanvas(L).then(c => { const im = card.querySelector('.ckimg'); im.innerHTML = ''; c.style.width = '100%'; im.appendChild(c); }).catch(() => { card.querySelector('.ckimg').textContent = 'Could not draw this question.'; });
  }
  const nav = q('#ckNav'), pages = Math.ceil(list.length / 6);
  if (pages > 1) {
    const mk = (t, p) => { const b = document.createElement('button'); b.className = 'ghost'; b.textContent = t; b.onclick = () => { chk.page = p; renderCheck(body); root.scrollTo(0, 0); }; nav.appendChild(b); };
    if (chk.page > 0) mk('‹ Previous', chk.page - 1);
    nav.insertAdjacentHTML('beforeend', `<span class="help">${chk.page + 1} / ${pages}</span>`);
    if (chk.page < pages - 1) mk('Next ›', chk.page + 1);
  }
}

/* ---------------- papers on this device ---------------- */
async function renderPapers(body) {
  const idx = await qb.index(), have = await qb.papersHave();
  const need = {}; for (const [c, P] of Object.entries(idx)) { (need[P.lv] = need[P.lv] || new Set()).add(c); if (P.ms) need[P.lv].add(P.ms); }
  body.innerHTML = `<div class="qbcard"><h3>Papers on this device</h3>
    <p class="help">The papers are copied once from your Google Drive (the <b>ol_past_papers</b> and <b>a_level_papers</b> folders, anywhere in your Drive) and kept in the app, so sheets work offline. You can also choose PDF files from this device. File names like <b>0478_s24_qp_11.pdf</b> are recognised.</p>
    ${BASES.map(([k, t]) => { const n = need[k] ? need[k].size : 0, h = need[k] ? [...need[k]].filter(c => have.has(c)).length : 0; return `<div class="pstat"><b>${t}</b><span>${h} of ${n}</span><div class="prog"><b style="width:${n ? Math.round(100 * h / n) : 0}%"></b></div></div>`; }).join('')}
    <div class="row"><button class="primary" id="pDrive">Get papers from Google Drive</button><button class="ghost" id="pFiles">Choose PDF files</button><button class="ghost" id="pDir">Choose a folder</button></div>
    <p class="help" id="pMsg"></p>
    <details><summary class="help">Missing papers</summary><p class="help mono">${BASES.flatMap(([k]) => need[k] ? [...need[k]].filter(c => !have.has(c)) : []).sort().join(' · ') || 'None'}</p></details>
    <input type="file" id="pIn" accept="application/pdf" multiple hidden><input type="file" id="pInD" webkitdirectory multiple hidden></div>`;
  const q = s => body.querySelector(s), msg = q('#pMsg');
  const go = async files => {
    msg.textContent = 'Adding…';
    const r = await qb.importFiles(files, (i, n) => msg.textContent = `Adding ${i + 1} of ${n}…`);
    ctx.toast(`${r.ok} papers added${r.skip ? `, ${r.skip} files skipped` : ''}`); renderPapers(body);
  };
  q('#pDrive').onclick = async () => {
    const b = q('#pDrive'); b.disabled = true;
    try { const r = await qb.importFromDrive(t => msg.textContent = t); ctx.toast(r.found ? `${r.ok} papers copied from Google Drive` : 'No missing papers were found in your Google Drive'); }
    catch (e) { msg.textContent = e.message; b.disabled = false; return; }
    renderPapers(body);
  };
  q('#pFiles').onclick = () => q('#pIn').click(); q('#pDir').onclick = () => q('#pInD').click();
  q('#pIn').onchange = e => go(e.target.files); q('#pInD').onchange = e => go(e.target.files);
}

/* ---------------- quick sheet from a board sub-topic ---------------- */
// t: the open topic. Finds its syllabus sub-topic (or asks once for topics you added yourself).
export async function quick(o, t) {
  ctx = o; qb.init({ toast: o.toast });
  try { await qb.index(); } catch (e) { o.toast('The question index is not saved yet. Open the app once with internet.'); return; }
  const base = baseOf(t.level), T = qb.topicsOf(base);
  let sub = T.find(x => x.name === t.orig) ? [t.orig] : ((await store.get('kv', 'qb:map:' + t.id)) || []);
  const B = await qb.bank();
  const chTopics = T.filter(x => x.ch.n === t.chapter || (x.ch.merged || []).includes(t.chapter));
  const w = document.createElement('div'); w.className = 'modalWrap';
  const draw = () => {
    const count = sub.length ? qb.filterLeaves(B, { lv: base, topics: sub, type: 'practice' }).length : 0;
    w.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><h2>Past paper questions</h2>
      <p class="help"><b>${esc(t.name)}</b>${sub.length && sub[0] !== t.orig ? ' · from ' + esc(sub.join(', ')) : ''} · ${count} questions in the bank</p>
      ${!T.find(x => x.name === t.orig) ? `<label>Which syllabus sub-topics does this lesson cover?<div class="qbtree">${chTopics.map(x => `<label class="tog"><input type="checkbox" data-tp="${esc(x.name)}" ${sub.includes(x.name) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('')}</div></label>` : ''}
      <div class="row">${[['practice', 'Practice sheet'], ['test', 'Test']].map(([k, n]) => `<button data-ty="${k}" class="${(o.type || 'practice') === k ? 'primary' : ''}">${n}</button>`).join('')}</div>
      <div class="row">${[3, 5, 8, 10, 15].map(n => `<button data-n="${n}" class="${(o.n || 5) === n ? 'primary' : ''}">${n}</button>`).join('')}<span class="help">questions</span></div>
      <div class="qkkw"><label>Keywords (optional)<input id="qkKw" placeholder="e.g. 1d, bubble sort" value="${esc(o.kw || '')}"></label>
      <label>Leave out (optional)<input id="qkEx" placeholder="e.g. 2d" value="${esc(o.ex || '')}"></label></div>
      <div class="kwchips" id="qkChips"></div>
      <p class="help" id="qkCnt"></p>
      <label class="tog"><input type="checkbox" id="qkMs" ${o.ms ? 'checked' : ''}> Also add the mark scheme after the questions</label>
      <div class="row"><button class="primary" id="qkGo" ${sub.length ? '' : 'disabled'}>Make and add to this board</button><button id="qkNo">Cancel</button></div>
      <div id="qkOut"></div></div>`;
    w.querySelectorAll('[data-tp]').forEach(cb => cb.onchange = async () => { sub = [...w.querySelectorAll('[data-tp]:checked')].map(x => x.dataset.tp); await store.put('kv', 'qb:map:' + t.id, sub); draw(); });
    w.querySelectorAll('[data-ty]').forEach(b => b.onclick = () => { o.type = b.dataset.ty; draw(); });
    w.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { o.n = +b.dataset.n; draw(); });
    w.querySelector('#qkMs').onchange = e => { o.ms = e.target.checked; };
    const cnt = () => { const n = sub.length ? qb.filterLeaves(B, { lv: base, topics: sub, type: o.type || 'practice', keywords: o.kw, exclude: o.ex, kwAll: true, secondary: !!(o.kw || '').trim() }).length : 0; w.querySelector('#qkCnt').textContent = (o.kw || o.ex) ? `${n} question${n === 1 ? '' : 's'} match these words` : ''; };
    const drawChips = () => chips(w.querySelector('#qkChips'), sub.length ? qb.suggestWords(B, { lv: base, topics: sub, type: o.type || 'practice', secondary: true }, 16) : [], () => ({ kw: o.kw, ex: o.ex }), (k, x) => { o.kw = k; o.ex = x; w.querySelector('#qkKw').value = k; w.querySelector('#qkEx').value = x; drawChips(); cnt(); });
    drawChips();
    w.querySelector('#qkKw').oninput = e => { o.kw = e.target.value; cnt(); };
    w.querySelector('#qkEx').oninput = e => { o.ex = e.target.value; cnt(); };
    cnt();
    w.querySelector('#qkNo').onclick = () => w.remove();
    w.querySelector('#qkGo').onclick = async () => {
      const type = o.type || 'practice';
      const f = { lv: base, batch: t.level, type, topics: sub, papers: [], keywords: o.kw || '', exclude: o.ex || '', kwAll: true, years: [], series: [], count: o.n || 5, secondary: !!(o.kw || '').trim(), title: `${type === 'test' ? 'Test' : 'Practice'} · ${t.name}` };
      w.querySelector('#qkGo').disabled = true;
      await run(w.querySelector('#qkOut'), f, false, async r => {
        w.remove();
        await o.addToBoard(new File([r.qBlob], qb.fileName(r.meta, 'q'), { type: 'application/pdf' }));
        if (o.ms) await o.addToBoard(new File([r.mBlob], qb.fileName(r.meta, 'm'), { type: 'application/pdf' }));
        o.toast(`${r.meta.count} questions added to the board${o.ms ? ' with the mark scheme' : ''}. Saved under Past papers › Saved sheets.`);
      });
      const g = w.querySelector('#qkGo'); if (g) g.disabled = false;
    };
  };
  document.body.appendChild(w); draw();
  w.addEventListener('pointerdown', e => { if (e.target === w) w.remove(); });
}
