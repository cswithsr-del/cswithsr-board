// Past-paper question generator. Works offline: the index ships with the app (qbank/index.json),
// the papers are added once on each device and kept in IndexedDB ('blobs', key 'qbp:<code>').
// Tests and practice sheets never repeat a question already used for the same batch and sheet type.
import * as store from './store.js';
import { LEVELS } from './syllabus.js';
import { lib as jspdf } from './export.js';
import * as drive from './drive.js';
import { IDEAS } from './qbwords.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SES = { m: 'Feb/March', s: 'May/June', w: 'Oct/Nov' };
const LVNAME = { ol: 'O Level / IGCSE', as: 'AS Level', a2: 'A2 Level' };
const LVCHIP = { ol: 'O LEVEL 2210 · IGCSE 0478', as: 'AS LEVEL 9618', a2: 'A2 LEVEL 9618' };
const yearOf = s => 2000 + +s.slice(1);
const paperRef = code => { const [sub, ses, , cp] = code.split('_'); return `${sub}/${cp} · ${SES[ses[0]]} ${yearOf(ses)}`; };
const partRef = id => { const [q, p, s] = id.split('.'); return q + (p ? `(${p})` : '') + (s ? `(${s})` : ''); };
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
const LET = 'abcdefghijklmnop';
const shortT = t => t.split(' ')[0];
let ctx = { toast: m => console.log(m) };
export function init(o) { ctx = o; }

/* ---------------- index and bank ---------------- */
let IDX = null, BANK = null;
export function index() { if (!IDX) IDX = fetch('qbank/index.json').then(r => { if (!r.ok) throw new Error('index'); return r.json(); }).catch(e => { IDX = null; throw e; }); return IDX; }
async function fixes() { return (await store.get('kv', 'qb:fix')) || {}; }
export async function bank(force) {
  if (BANK && !force) return BANK;
  const idx = await index(), fx = await fixes(), leaves = [], byKey = {};
  for (const [code, P] of Object.entries(idx)) {
    const nodes = {}; P.q.forEach(it => nodes[it.id] = it);
    for (const it of P.q) {
      if (!('m' in it)) continue;
      const key = code + '|' + it.id, f = fx[key] || {};
      const L = { key, code, P, it, nodes, id: it.id, q: it.id.split('.')[0], tags: f.t || it.t || [], v: !!(f.v || it.v), off: !!f.off, lo: !!it.lo, yr: yearOf(P.s), ser: P.s[0], m: it.m, w: it.w || '', lv: P.lv, p: P.p };
      leaves.push(L); byKey[key] = L;
    }
  }
  BANK = { leaves, byKey, idx, fx };
  return BANK;
}
// syllabus topics for a base level, with their chapter and paper
export function topicsOf(lv) {
  const L = LEVELS.find(l => l.id === lv && !l.base), out = [];
  for (const p of L.papers) for (const ch of p.chapters) for (const t of [...ch.topics, ...(ch.legacy || [])]) out.push({ name: t, ch, paper: p });
  return out;
}
const chapterOfTopic = (lv, name) => (topicsOf(lv).find(t => t.name === name) || {}).ch;

/* ---------------- papers on this device ---------------- */
const CODE_RX = /(0478|2210|9618)_([msw]\d\d)_(qp|ms)_(\d\d)/i;
export async function papersHave() { return new Set((await store.getPrefix('kv', 'qbh:')).map(([k]) => k.slice(4))); }
export async function importFiles(files, progress) {
  let ok = 0, skip = 0; const idx = await index(), want = new Set();
  for (const [c, P] of Object.entries(idx)) { want.add(c); if (P.ms) want.add(P.ms); }
  const list = [...files].filter(f => /\.pdf$/i.test(f.name));
  for (let i = 0; i < list.length; i++) {
    const f = list[i], m = f.name.match(CODE_RX); progress && progress(i, list.length);
    if (!m) { skip++; continue; }
    const code = `${m[1] === '2210' ? '0478' : m[1]}_${m[2].toLowerCase()}_${m[3].toLowerCase()}_${m[4]}`;
    if (!want.has(code)) { skip++; continue; }
    const buf = await f.arrayBuffer();
    await store.put('blobs', 'qbp:' + code, buf); await store.put('kv', 'qbh:' + code, { size: buf.byteLength, name: f.name, at: Date.now() }); ok++;
  }
  store.persist();
  return { ok, skip };
}

// find the papers anywhere in the teacher's Google Drive and copy the missing ones into the app
export async function importFromDrive(progress) {
  const idx = await index(), want = new Set();
  for (const [c, P] of Object.entries(idx)) { want.add(c); if (P.ms) want.add(P.ms); }
  const have = await papersHave(), missing = new Set([...want].filter(c => !have.has(c)));
  if (!missing.size) return { ok: 0, found: 0, missing: 0 };
  if (!drive.connected()) { const e = new Error('Google Drive is not connected in this app yet (Drive uploads, then Connect Drive).'); e.auth = true; throw e; }
  progress && progress('Looking for the papers in your Google Drive…');
  const found = new Map(); let page = '';
  const q = "(name contains '0478_' or name contains '2210_' or name contains '9618_') and trashed=false and (mimeType='application/pdf' or name contains '.pdf')";
  do {
    const r = await drive.api('https://www.googleapis.com/drive/v3/files?pageSize=1000&fields=nextPageToken,files(id,name,size)&q=' + encodeURIComponent(q) + (page ? '&pageToken=' + page : ''));
    if (!r.ok) throw new Error('Google Drive search failed (' + r.status + ')');
    const j = await r.json(); page = j.nextPageToken || '';
    for (const f of j.files || []) {
      const m = f.name.match(CODE_RX); if (!m) continue;
      const code = `${m[1] === '2210' ? '0478' : m[1]}_${m[2].toLowerCase()}_${m[3].toLowerCase()}_${m[4]}`;
      if (missing.has(code) && !found.has(code)) found.set(code, f);
    }
  } while (page);
  let ok = 0, i = 0;
  for (const [code, f] of found) {
    progress && progress(`Copying papers from Google Drive… ${++i} of ${found.size}`);
    const r = await drive.api(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`);
    if (!r.ok) continue;
    const buf = await r.arrayBuffer();
    if (new Uint8Array(buf.slice(0, 5)).join() !== '37,80,68,70,45') continue; // not a PDF
    await store.put('blobs', 'qbp:' + code, buf); await store.put('kv', 'qbh:' + code, { size: buf.byteLength, name: f.name, at: Date.now(), drive: f.id }); ok++;
  }
  store.persist();
  return { ok, found: found.size, missing: missing.size - ok };
}

/* ---------------- pdf.js pages ---------------- */
let pdfReady = null; const docs = new Map(), pageCache = new Map();
function pdfLib() {
  if (!pdfReady) pdfReady = new Promise((ok, no) => {
    if (window.pdfjsLib) return ok(window.pdfjsLib);
    const s = document.createElement('script'); s.src = 'vendor/pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; ok(window.pdfjsLib); };
    s.onerror = () => no(new Error('pdf.js missing')); document.head.appendChild(s);
  });
  return pdfReady;
}
async function doc(code) {
  if (docs.has(code)) return docs.get(code);
  const buf = await store.get('blobs', 'qbp:' + code);
  if (!buf) throw Object.assign(new Error('missing paper ' + code), { missing: code });
  const lib = await pdfLib(); const d = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
  docs.set(code, d); if (docs.size > 10) { const [k, o] = docs.entries().next().value; docs.delete(k); o.destroy && o.destroy(); }
  return d;
}
const PX = 1240; // page width in pixels when rendering (about 150 dpi on A4)
function pageCanvas(code, pg) {
  const k = code + '#' + pg;
  if (pageCache.has(k)) { const c = pageCache.get(k); pageCache.delete(k); pageCache.set(k, c); return c; }
  const pr = (async () => {
    const d = await doc(code), p = await d.getPage(pg + 1), v1 = p.getViewport({ scale: 1 });
    const vp = p.getViewport({ scale: PX / v1.width }), c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await p.render({ canvasContext: g, viewport: vp }).promise;
    return c;
  })();
  pr.catch(() => pageCache.delete(k));
  pageCache.set(k, pr); while (pageCache.size > 14) pageCache.delete(pageCache.keys().next().value);
  return pr;
}
// one crop: page region [pg, y0, y1] between x0..x1 (fractions), label boxes painted white, new labels drawn
async function crop(code, reg, x0, x1, masks, labels) {
  const pc = await pageCanvas(code, reg[0]), W = pc.width, H = pc.height;
  const sx = Math.round(x0 * W), sy = Math.max(0, Math.round(reg[1] * H)), sw = Math.round((x1 - x0) * W), sh = Math.max(4, Math.round((reg[2] - reg[1]) * H));
  const c = document.createElement('canvas'); c.width = sw; c.height = sh; const g = c.getContext('2d');
  g.drawImage(pc, sx, sy, sw, sh, 0, 0, sw, sh);
  // very light grey becomes white: removes download-site watermarks, keeps table shading and text
  const im = g.getImageData(0, 0, sw, sh), px = im.data;
  for (let i = 0; i < px.length; i += 4) if (px[i] > 225 && px[i + 1] > 225 && px[i + 2] > 225) px[i] = px[i + 1] = px[i + 2] = 255;
  g.putImageData(im, 0, 0);
  g.fillStyle = '#fff';
  for (const m of masks) if (m && m[0] === reg[0]) g.fillRect(m[1] * W - sx - 2, m[2] * H - sy - 2, (m[3] - m[1]) * W + 4, (m[4] - m[2]) * H + 4);
  for (const L of labels) if (L.box[0] === reg[0]) {
    const h = (L.box[4] - L.box[2]) * H; g.fillStyle = '#000'; g.font = `bold ${Math.round(h * 0.82)}px Arial, Helvetica, sans-serif`; g.textBaseline = 'alphabetic';
    g.fillText(L.text, L.box[1] * W - sx, L.box[4] * H - sy - h * 0.2);
  }
  return c;
}

/* ---------------- choosing questions ---------------- */
function histKey(batch, type) { return `qb:used:${batch}:${type}`; }
export async function history(batch, type) { return (await store.get('kv', histKey(batch, type))) || {}; }
export async function resetHistory(batch, type) { await store.del('kv', histKey(batch, type)); }
const terms = t => (t || '').toLowerCase().split(/[,;]+/).map(s => s.trim().replace(/[’']/g, '').replace(/[^a-z0-9\- ]/g, '')).filter(Boolean);
function hitWord(L, k) { const w = ' ' + L.w + ' '; return k.split(/\s+/).every(p => w.includes(' ' + p)); }
function wordsMatch(L, kws, all) { if (!kws.length) return true; return all ? kws.every(k => hitWord(L, k)) : kws.some(k => hitWord(L, k)); }
// keywords worth offering for a choice of sub-topics: words common in these questions but rarer elsewhere
const SUGGEST_STOP = new Set('computer program programs system systems student students example examples give name names store stored stores value values number numbers user users answer answers question questions method methods identify state describe explain complete write written shows needs need make made each when what which where also more most must only used uses using different reason reasons following other another first second third three four five working space line lines marks mark table tables data company school shop teacher information given correct correctly'.split(' '));
let allFreq = null;
export function suggestWords(B, f, n = 18) {
  const base = filterLeaves(B, { ...f, keywords: '', exclude: '' });
  if (!base.length) return [];
  // first the hand-picked ideas for these sub-topics, with how many questions each finds
  const tps = f.topics && f.topics.length ? f.topics : topicsOf(f.lv).filter(t => !f.papers || !f.papers.length || f.papers.includes(t.paper.id)).map(t => t.name);
  const seen = new Set(), ideas = [];
  for (const t of tps) for (const w of IDEAS[t] || []) {
    const k = terms(w)[0]; if (!k || seen.has(k)) continue; seen.add(k);
    const c = base.filter(L => hitWord(L, k)).length; if (c) ideas.push({ w: k, n: c });
  }
  if (ideas.length >= 4) return ideas.sort((a, b) => b.n - a.n).slice(0, Math.max(n, 24));
  if (!allFreq || allFreq.lv !== f.lv) {
    allFreq = { lv: f.lv, n: 0, c: new Map() };
    for (const L of B.leaves) if (L.lv === f.lv) { allFreq.n++; for (const w of L.w.split(' ')) allFreq.c.set(w, (allFreq.c.get(w) || 0) + 1); }
  }
  const c = new Map(); for (const L of base) for (const w of L.w.split(' ')) if (w) c.set(w, (c.get(w) || 0) + 1);
  const out = [];
  for (const [w, k] of c) {
    if (k < 2 || (k > base.length * 0.7 && !['1d', '2d'].includes(w)) || SUGGEST_STOP.has(w) || /^\d+$/.test(w) || w.length < 2) continue;
    const lift = (k / base.length) / (((allFreq.c.get(w) || 0) + 1) / allFreq.n);
    if (lift < 1.6 && !['1d', '2d'].includes(w)) continue;
    out.push({ w, n: k, s: Math.log(k + 1) * Math.log(lift + 1) + (['1d', '2d'].includes(w) ? 5 : 0) });
  }
  out.sort((a, b) => b.s - a.s);
  // drop words that are the start of a stronger one already shown (encrypt / encryption)
  const pick = [];
  for (const o of out) { if (pick.some(p => p.w.startsWith(o.w) || o.w.startsWith(p.w))) continue; pick.push(o); if (pick.length >= n) break; }
  return pick.sort((a, b) => b.n - a.n);
}
export function filterLeaves(B, f) {
  const kws = terms(f.keywords), outs = terms(f.exclude);
  const tset = f.topics && f.topics.length ? new Set(f.topics) : null;
  return B.leaves.filter(L => {
    if (L.off || L.lv !== f.lv) return false;
    if (f.papers && f.papers.length && !f.papers.includes(L.p)) return false;
    if (tset) { const tg = f.secondary ? L.tags : L.tags.slice(0, 1); if (!tg.some(t => tset.has(t))) return false; }
    if (f.years && f.years.length && !f.years.includes(L.yr)) return false;
    if (f.series && f.series.length && !f.series.includes(L.ser)) return false;
    if (f.type === 'test' && !L.v) return false;
    if (!wordsMatch(L, kws, f.kwAll)) return false;
    if (outs.some(k => hitWord(L, k))) return false;
    return true;
  });
}
// a part plus the parts it needs (Paper 4 tasks, "using your answer to part (a)")
function closure(B, L) {
  const out = [L.key], seen = new Set(out);
  for (let i = 0; i < out.length; i++) for (const d of (B.byKey[out[i]].it.d || [])) {
    for (const x of B.leaves) if (x.code === B.byKey[out[i]].code && (x.id === d || x.id.startsWith(d + '.')) && !seen.has(x.key)) { seen.add(x.key); out.push(x.key); }
  }
  return out;
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// returns { picks: [keys], short: n wanted but missing }
export async function choose(f, reuseOld) {
  const B = await bank(), cand = filterLeaves(B, f), used = await history(f.batch, f.type);
  const fresh = shuffle(cand.filter(L => !used[L.key]));
  // spread across papers: round-robin by paper
  const byPaper = new Map(); for (const L of fresh) { if (!byPaper.has(L.code)) byPaper.set(L.code, []); byPaper.get(L.code).push(L); }
  const order = []; const lists = shuffle([...byPaper.values()]);
  while (lists.some(l => l.length)) for (const l of lists) if (l.length) order.push(l.shift());
  const picks = [], seen = new Set();
  const take = L => { const cl = closure(B, L); if (cl.some(k => seen.has(k) && k === L.key)) return; cl.forEach(k => { if (!seen.has(k)) { seen.add(k); picks.push(k); } }); };
  for (const L of order) { if (picks.length >= f.count) break; if (!seen.has(L.key)) take(L); }
  let short = Math.max(0, f.count - picks.length);
  if (short && reuseOld) {
    const old = cand.filter(L => used[L.key] && !seen.has(L.key)).sort((a, b) => used[a.key] - used[b.key]);
    for (const L of old) { if (picks.length >= f.count) break; take(L); }
    short = Math.max(0, f.count - picks.length);
  }
  return { picks, short, available: fresh.length, total: cand.length, usedMatch: cand.length - fresh.length };
}

/* ---------------- building the sheet ---------------- */
// group picked parts by question, keep the paper's order inside a question
function groups(B, picks) {
  const map = new Map();
  for (const k of picks) { const L = B.byKey[k], g = L.code + '|' + L.q; if (!map.has(g)) map.set(g, []); map.get(g).push(L); }
  const out = [];
  for (const [g, list] of map) {
    const ids = list[0].P.q.map(x => x.id); list.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    out.push({ code: list[0].code, q: list[0].q, leaves: list, P: list[0].P, nodes: list[0].nodes });
  }
  return out;
}
// numbering inside a question: parts (a), (b)… and sub-parts (i), (ii)… only when more than one is shown
function plan(G, num) {
  const uniq = a => [...new Set(a)];
  const ids = G.leaves.map(L => L.id);
  const parts = uniq(ids.map(id => id.split('.')[1]).filter(Boolean)), multiP = parts.length > 1;
  const subsOf = p => uniq(ids.filter(id => id.split('.')[1] === p && id.split('.')[2]).map(id => id.split('.')[2]));
  const need = new Set(G.leaves.flatMap(L => L.it.ns || []));
  const blocks = [], added = new Set();
  for (const L of G.leaves) {
    const [q, p, s] = L.id.split('.'), chain = [q, p && `${q}.${p}`, s && L.id].filter(Boolean);
    for (const c of chain.slice(0, -1)) {
      if (added.has(c)) continue; added.add(c);
      const n = G.nodes[c]; if (n && need.has(c) && n.r && n.r.length) blocks.push({ id: c, node: n, kind: c.includes('.') ? 'pstem' : 'qstem' });
    }
    blocks.push({ id: L.id, node: L.it, kind: 'leaf', L });
  }
  const box = (n, x0, x1) => [n.l[0], x0, n.l[2], x1, n.l[4]];
  const partShown = new Set(blocks.filter(b => b.kind === 'pstem').map(b => b.id.split('.')[1]));
  const firstSub = {};
  // line every question up on the same columns: when the outer levels are not shown, move the text left
  // so the first line starts where a question's text starts (number column, then text), right edge unchanged
  const depth = b => b.kind === 'qstem' ? 0 : b.id.split('.').length - 1;
  const minD = Math.min(...blocks.map(depth)), anyRoman = parts.some(p => subsOf(p).length > 1);
  const shift = minD === 1 ? (multiP ? 0 : 1) : minD === 2 ? (multiP ? 0 : anyRoman ? 1 : 2) : 0;
  const X0 = 0.07 + shift * 0.0387; blocks.x0 = X0;
  blocks.forEach((b, i) => {
    const [q, p, s] = b.id.split('.'), n = b.node;
    const chain = [q, p && `${q}.${p}`, s && b.id].filter(Boolean);
    b.masks = chain.map(c => (G.nodes[c] || {}).l).filter(Boolean);
    b.labels = [];
    const letter = p ? `(${LET[parts.indexOf(p)]})` : '';
    const subs = p ? subsOf(p) : [], roman = s && subs.length > 1 ? `(${ROMAN[subs.indexOf(s)]})` : '';
    if (!p) b.labels.push({ box: n.l, text: String(num) });
    else if (!s) { if (multiP) b.labels.push({ box: n.l, text: letter }); }
    else {
      if (roman) b.labels.push({ box: n.l, text: roman });
      if (multiP && !partShown.has(p) && !firstSub[p]) b.labels.push({ box: box(n, 0.1205, 0.15), text: letter });
      firstSub[p] = true;
    }
    if (i === 0 && p) b.labels.push({ box: box(n, X0 + 0.0123, X0 + 0.048), text: String(num) });
    if (b.kind === 'leaf') b.disp = String(num) + (multiP ? letter : '') + roman;
  });
  return blocks;
}

/* ---------------- PDF ---------------- */
const A4W = 595.28, A4H = 841.89, MX = 30, CW = A4W - 2 * MX;
let logoImg = null;
function logo() { if (!logoImg) logoImg = new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = 'icons/logo.png'; }); return logoImg; }
async function headerImage(o) { // brand band drawn with the app fonts
  await document.fonts.ready.catch(() => {});
  const c = document.createElement('canvas'), S = 3; c.width = Math.round(A4W * S); c.height = Math.round((o.first ? 96 : 34) * S);
  const g = c.getContext('2d'); g.scale(S, S);
  const grad = g.createLinearGradient(0, 0, A4W, 0); grad.addColorStop(0, '#0A112D'); grad.addColorStop(1, '#060918');
  g.fillStyle = grad; g.fillRect(0, 0, A4W, c.height / S);
  g.fillStyle = '#F2B53A'; g.fillRect(0, c.height / S - 2.5, A4W, 2.5);
  const L = await logo();
  if (o.first) {
    if (L) g.drawImage(L, MX, 14, 54 * L.width / L.height, 54);
    const x = MX + (L ? 54 * L.width / L.height + 14 : 0);
    g.fillStyle = '#F2B53A'; g.font = '700 9px "JetBrains Mono", monospace'; g.fillText(o.kicker.toUpperCase(), x, 30);
    g.fillStyle = '#ffffff'; g.font = '700 19px "Space Grotesk", Arial, sans-serif'; g.fillText(o.title.slice(0, 60), x, 52);
    g.fillStyle = '#3FE0FF'; g.font = '700 8.5px "JetBrains Mono", monospace'; g.fillText(o.sub.toUpperCase().slice(0, 95), x, 70);
    g.fillStyle = '#b9b0d6'; g.font = '500 8px "JetBrains Mono", monospace'; g.textAlign = 'right'; g.fillText('@cswithsr', A4W - MX, 30);
  } else {
    if (L) g.drawImage(L, MX, 5, 24 * L.width / L.height, 24);
    g.fillStyle = '#ffffff'; g.font = '700 10px "Space Grotesk", Arial, sans-serif'; g.fillText(o.title.slice(0, 80), MX + (L ? 24 * L.width / L.height + 10 : 0), 21);
    g.fillStyle = '#F2B53A'; g.font = '700 8px "JetBrains Mono", monospace'; g.textAlign = 'right'; g.fillText('CSWITHSR', A4W - MX, 21);
  }
  return { url: c.toDataURL('image/png'), h: c.height / S };
}
// split a crop taller than a page at a clear white band (a gap between lines), never through a line or a figure
function splitAt(c, want) {
  const g = c.getContext('2d'), W = c.width, from = Math.max(20, Math.floor(want * 0.45)), to = Math.min(c.height - 1, Math.floor(want));
  const data = g.getImageData(0, from, W, to - from).data, BAND = 10;
  let run = 0;
  for (let y = to - from - 1; y >= 0; y--) {
    let white = true; const row = y * W * 4;
    for (let x = 0; x < W; x += 2) { const i = row + x * 4; if (data[i] < 230 || data[i + 1] < 230 || data[i + 2] < 230) { white = false; break; } }
    run = white ? run + 1 : 0;
    if (run >= BAND) return from + y + Math.floor(BAND / 2);
  }
  return -1;
}
function sliceCanvas(c, y0, y1) { const o = document.createElement('canvas'); o.width = c.width; o.height = y1 - y0; o.getContext('2d').drawImage(c, 0, y0, c.width, y1 - y0, 0, 0, c.width, y1 - y0); return o; }

class Writer {
  constructor(D, o) { this.D = D; this.o = o; this.doc = null; this.y = 0; this.n = 0; }
  async page() {
    if (!this.doc) this.doc = new this.D({ unit: 'pt', format: 'a4', compress: true }); else this.doc.addPage('a4', 'portrait');
    this.n++; const h = await headerImage({ ...this.o, first: this.n === 1 });
    this.doc.addImage(h.url, 'PNG', 0, 0, A4W, h.h, undefined, 'FAST'); this.y = h.h + 16; this.top = this.y;
    if (this.n === 1 && this.o.intro) this.o.intro(this);
  }
  room() { return A4H - 34 - this.y; }
  async ensure(h) { if (!this.doc || h > this.room()) await this.page(); }
  async text(t, size = 9, color = [110, 104, 140], bold = false, gap = 4) {
    if (!this.doc) await this.page();
    if (this.room() < size + 6) await this.page();
    const d = this.doc; d.setFont('helvetica', bold ? 'bold' : 'normal'); d.setFontSize(size); d.setTextColor(...color);
    const lines = d.splitTextToSize(t, CW); d.text(lines, MX, this.y + size); this.y += lines.length * size * 1.25 + gap;
  }
  async image(c, keepWith = 0) { // canvas of a crop, scaled to the content width
    const s = CW / c.width, cap = A4H - 34 - 60; let h = c.height * s;
    if (!this.doc) await this.page();
    const fresh = () => this.y <= this.top + 1;
    // anything that fits on one page is never cut: it moves to the next page whole
    if (!fresh() && (h > this.room() || h + keepWith > this.room()) && h + Math.min(keepWith, cap - h) <= cap) await this.page();
    while (h > this.room() + 0.5) {
      const fit = Math.floor(this.room() / s); let cut = splitAt(c, fit);
      if (cut < 0) { if (!fresh()) { await this.page(); continue; } cut = fit; }
      this.add(sliceCanvas(c, 0, cut), s); c = sliceCanvas(c, cut, c.height); h = c.height * s; await this.page();
    }
    this.add(c, s);
  }
  add(c, s) { const h = c.height * s; this.doc.addImage(c.toDataURL('image/jpeg', 0.88), 'JPEG', MX, this.y, CW, h, undefined, 'FAST'); this.y += h; }
  rule() { this.doc.setDrawColor(220, 214, 235); this.doc.setLineWidth(0.6); this.doc.line(MX, this.y + 4, A4W - MX, this.y + 4); this.y += 12; }
  finish(label) {
    const d = this.doc, N = d.getNumberOfPages();
    for (let i = 1; i <= N; i++) {
      d.setPage(i); d.setFont('helvetica', 'normal'); d.setFontSize(7.5); d.setTextColor(140, 134, 165);
      d.text(`CSwithSR · ${label}`, MX, A4H - 16); d.text(`Page ${i} of ${N}`, A4W - MX, A4H - 16, { align: 'right' });
    }
    d.setProperties({ title: label, author: 'CSwithSR · Sir Sameer Raza' });
    return d.output('blob');
  }
}

export async function buildPdfs(meta, picks, progress) {
  const B = await bank(), D = await jspdf(), Gs = groups(B, picks);
  const marks = picks.reduce((a, k) => a + B.byKey[k].m, 0);
  const test = meta.type === 'test';
  const kick = `${LVNAME[meta.lv]} · ${test ? 'Test' : 'Practice sheet'}`;
  const sub = `${LVCHIP[meta.lv]} · ${picks.length} questions · ${marks} marks${test ? ' · ' + Math.max(10, Math.round(marks * 1.2 / 5) * 5) + ' minutes' : ''}`;
  // question paper
  const W = new Writer(D, { kicker: kick, title: meta.title, sub, intro: w => {
    w.doc.setFont('helvetica', 'normal'); w.doc.setFontSize(10); w.doc.setTextColor(40, 36, 70);
    if (test) { w.doc.text('Name  ______________________________     Date  _______________     Marks  ______ / ' + marks, MX, w.y + 10); w.y += 26; }
    else { w.doc.setTextColor(110, 104, 140); w.doc.setFontSize(9); w.doc.text('Answer in the spaces given. The source of every question is shown under it.', MX, w.y + 8); w.y += 22; }
  } });
  let done = 0; const total = Gs.length * 2;
  for (let gi = 0; gi < Gs.length; gi++) {
    const G = Gs[gi], P = plan(G, gi + 1), cs = [], stem = [];
    for (const b of P) b.node.r.forEach((r, k) => { cs.push(crop(G.code, r, P.x0, 0.95, b.masks, b.labels)); stem.push(b.kind !== 'leaf' && k === b.node.r.length - 1); });
    for (let i = 0; i < cs.length; i++) cs[i] = await cs[i];
    // a stem always stays on the same page as the start of the part under it
    const hpt = c => c.height * CW / c.width;
    const keep = i => { if (!stem[i]) return 0; let j = i + 1, a = 0; while (j < cs.length && stem[j]) a += hpt(cs[j++]); return a + (j < cs.length ? Math.min(A4H - 140, hpt(cs[j])) : 0); };
    for (let i = 0; i < cs.length; i++) await W.image(cs[i], keep(i) + (i === cs.length - 1 && !test ? 16 : 0));
    if (!test) await W.text('Source: ' + paperRef(G.code) + ' · ' + G.leaves.map(L => partRef(L.id)).join(', '), 8, [120, 112, 160], false, 2);
    W.rule(); progress && progress(++done, total);
  }
  const qBlob = W.finish(`${meta.title} · Questions`);
  // mark scheme (sources always shown)
  const M = new Writer(D, { kicker: kick + ' · Mark scheme', title: meta.title, sub: `${LVCHIP[meta.lv]} · ${marks} marks · for teachers` });
  for (let gi = 0; gi < Gs.length; gi++) {
    const G = Gs[gi], P = plan(G, gi + 1), shared = new Set();
    for (const b of P) {
      if (b.kind !== 'leaf') continue;
      const L = b.L, ms = L.it.ms, lab = b.disp;
      await M.text(`${lab}   [${L.m} mark${L.m === 1 ? '' : 's'}]   ·   ${paperRef(G.code)} · ${partRef(L.id)}`, 9, [30, 26, 60], true, 3);
      if (!ms) { await M.text('No mark scheme row was found for this part. Check the original mark scheme.', 8.5, [200, 60, 60]); continue; }
      if (ms.s && shared.has(ms.s)) { await M.text('Marked together with the part above.', 8.5); continue; }
      if (ms.s) shared.add(ms.s);
      for (const r of ms.r) await M.image(await crop(G.P.ms, r, ms.x[0], ms.x[1], ms.l, []));
      M.y += 6;
    }
    M.rule(); progress && progress(++done, total);
  }
  const mBlob = M.finish(`${meta.title} · Mark scheme`);
  return { qBlob, mBlob, marks, groups: Gs.length };
}
/* ---------------- saving ---------------- */
export async function generate(f, reuseOld, progress) {
  const ch = await choose(f, reuseOld);
  if (!ch.picks.length) return { ...ch, empty: true };
  if (ch.short && !reuseOld && !f.allowShort) return { ...ch, needReuse: true };
  const B = await bank();
  const missing = [...new Set(ch.picks.flatMap(k => { const L = B.byKey[k]; return [L.code, L.P.ms].filter(Boolean); }))];
  const have = await papersHave(), lack = missing.filter(c => !have.has(c));
  if (lack.length) return { ...ch, lack };
  const id = Date.now().toString(36);
  const meta = { id, created: Date.now(), type: f.type, lv: f.lv, batch: f.batch, title: f.title || autoTitle(f), chapter: chapterKey(f), filters: f, picks: ch.picks };
  const out = await buildPdfs(meta, ch.picks, progress);
  meta.marks = out.marks; meta.count = ch.picks.length;
  await store.put('blobs', `qbpdf:${id}:q`, out.qBlob); await store.put('blobs', `qbpdf:${id}:m`, out.mBlob);
  await store.put('kv', 'qbs:' + id, meta);
  const used = await history(f.batch, f.type); const now = Date.now(); ch.picks.forEach(k => used[k] = now);
  await store.put('kv', histKey(f.batch, f.type), used);
  return { ...ch, meta, qBlob: out.qBlob, mBlob: out.mBlob };
}
function autoTitle(f) {
  const what = f.topics && f.topics.length ? (f.topics.length === 1 ? f.topics[0] : f.topics.length <= 3 ? f.topics.map(shortT).join(', ') : `${f.topics.length} sub-topics`) : f.papers && f.papers.length ? f.papers.map(p => 'Paper ' + p.slice(1)).join(' + ') : 'Whole subject';
  return `${f.type === 'test' ? 'Test' : 'Practice'} · ${what}`;
}
function chapterKey(f) {
  if (!f.topics || !f.topics.length) return f.papers && f.papers.length === 1 ? 'Paper ' + f.papers[0].slice(1) : 'Whole subject';
  const chs = [...new Set(f.topics.map(t => { const c = chapterOfTopic(f.lv, t); return c ? (c.label || String(c.n).padStart(2, '0')) + ' ' + c.name : '?'; }))];
  return chs.length === 1 ? chs[0] : 'Mixed chapters';
}
export async function sheets() { return (await store.getPrefix('kv', 'qbs:')).map(([, v]) => v).sort((a, b) => b.created - a.created); }
export async function sheetBlob(id, which) { return store.get('blobs', `qbpdf:${id}:${which}`); }
export async function deleteSheet(id) { await store.del('kv', 'qbs:' + id); await store.del('blobs', `qbpdf:${id}:q`); await store.del('blobs', `qbpdf:${id}:m`); }
export function fileName(meta, which) { return `CSwithSR ${meta.title.replace(/[\\/:*?"<>|·]+/g, ' ').replace(/\s+/g, ' ').trim()} ${which === 'm' ? 'Mark scheme' : 'Questions'} ${new Date(meta.created).toISOString().slice(0, 10)}.pdf`; }

/* ---------------- review ---------------- */
export async function setFix(key, patch) { const fx = await fixes(); fx[key] = { ...(fx[key] || {}), ...patch }; await store.put('kv', 'qb:fix', fx); BANK = null; }
export async function previewCanvas(L) {
  const P = plan({ code: L.code, q: L.q, leaves: [L], P: L.P, nodes: L.nodes }, Number(L.q));
  const cs = []; for (const b of P) for (const r of b.node.r) cs.push(await crop(L.code, r, 0.07, 0.95, b.masks, b.labels));
  const w = Math.max(...cs.map(c => c.width)), h = cs.reduce((a, c) => a + c.height + 8, 0), o = document.createElement('canvas'); o.width = w; o.height = h;
  const g = o.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); let y = 0; for (const c of cs) { g.drawImage(c, 0, y); y += c.height + 8; }
  return o;
}
export { paperRef, partRef, LVNAME, SES };
