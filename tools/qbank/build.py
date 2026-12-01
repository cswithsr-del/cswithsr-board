# usage: python3 build.py WORK_DIR [REVIEW_JSON]   (WORK_DIR has out/raw.json and syl.json)
# Writes WORK_DIR/out/index.json: everything the app needs except the papers themselves
# (crop boxes, marks, sub-topic tags, a bag of search words, mark scheme boxes). No question text.
import json, re, collections, sys, os, tags
W = sys.argv[1]
raw = json.load(open(W + '/out/raw.json')); syl = json.load(open(W + '/syl.json'))
review = json.load(open(sys.argv[2])) if len(sys.argv) > 2 and os.path.exists(sys.argv[2]) else {}
RULES = {'ol': tags.OL, 'as': tags.AS, 'a2': tags.A2}
comp = {lv: {k: [(re.compile(p if isinstance(p, str) else p[0]), 1 if isinstance(p, str) else p[1]) for p in v] for k, v in D.items()} for lv, D in RULES.items()}

def lvl(code):
    subj, ses, _, cp = code.split('_'); pn = cp[0]
    if subj in ('0478', '2210'): return 'ol', 'p' + pn
    return ('as' if pn in '12' else 'a2'), 'p' + pn

def allowed(lv, pid):
    P = [p for p in syl[lv] if p['id'] == pid or lv == 'a2']  # A2 Paper 3 also asks theory from chapters 19-20
    return [t for p in P for c in p['ch'] for t in c['t']]

def score(lv, names, txt):
    out = {}
    for n in names:
        s = 0
        for rx, w in comp[lv][n]:
            for part, f in txt:
                if rx.search(part): s += w * f
        if s: out[n] = round(s, 2)
    return out

STOP = set('the and for are that this with from have has been which will when what each your their there these those into than then them they its can may must use used using one two three four five six seven eight nine ten given show shown state give explain describe identify complete write following below above table data part question answer marks mark per box tick should would could also only other between how why who where any all not but was were being more most such some working space'.split())
RX2D = re.compile(r'two-dimension|\b2-?d\b|array\s*\[[^\]]*,[^\]]*\]|\b[a-z]\w*\[\s*[\w+\-]+\s*,\s*[\w+\-]+\s*\]', re.I)
RX1D = re.compile(r'one-dimension|\b1-?d\b|array\s*\[[^\],]*\]', re.I)
def words(t):
    out = {w for w in re.findall(r'[a-z0-9][a-z0-9\-]{1,}', t.lower()) if w not in STOP and re.search(r'[a-z]', w) and len(w) > 2 or w in ('1d', '2d')}
    # array shape markers so a search can ask for "1d" and leave out "2d"
    d2 = bool(RX2D.search(t)); arr = bool(re.search(r'\barrays?\b', t, re.I))
    if d2: out |= {'2d', 'two-dimensional'}
    if RX1D.search(t) or (arr and not d2): out |= {'1d', 'one-dimensional'}
    return sorted(out)
GENERIC = set('state describe explain identify complete computer system data program different following reason reasons'.split())
CTX = re.compile(r'\b(this|these|the (table|algorithm|program|pseudocode|flowchart|diagram|circuit|student|company|system|code|file|database|robot|image|teacher|school|shop|website|network|data|statement|expression|function|procedure|module|array|text)|shown|above|below|given)\b', re.I)
def needs_stem(stem_node, leaf_text):
    if not stem_node or not stem_node['regions']: return False
    if len(re.findall(r'[A-Za-z]{2,}', leaf_text)) < 9: return True  # a short part ("Serial full-duplex") cannot stand alone
    st = stem_node['text']; h = sum(r['y1'] - r['y0'] for r in stem_node['regions'])
    if h > 0.09: return True  # stem holds a table, figure or code
    sw = {w for w in re.findall(r'[a-z]{5,}', st.lower())} - GENERIC
    lw = {w for w in re.findall(r'[a-z]{5,}', leaf_text.lower())} - GENERIC
    return bool(sw & lw) or bool(CTX.search(leaf_text))

idx = {}; stats = collections.Counter(); low = []
for code, r in sorted(raw.items()):
    if '_qp_' not in code: continue
    lv, pid = lvl(code); names = allowed(lv, pid)
    mc = code.replace('_qp_', '_ms_'); rows = raw.get(mc, {}).get('rows', {})
    nodes = {n['id']: n for n in r['nodes']}
    items = []
    for n in r['nodes']:
        it = dict(id=n['id'], r=[[g['pg'], g['y0'], g['y1']] for g in n['regions']], l=[n['label']['pg'], n['label']['x0'], n['label']['y0'], n['label']['x1'], n['label']['y1']])
        if n['leaf']:
            chain = ['.'.join(n['id'].split('.')[:k]) for k in range(1, n['id'].count('.') + 1)]
            stem = ' '.join(nodes[c]['text'] for c in chain if c in nodes)
            ms = rows.get(n['id']) or (rows.get(n['id'].rsplit('.', 1)[0]) if '.' in n['id'] else None)
            n['_sc'] = score(lv, names, [(n['text'].lower(), 2), (stem.lower(), 0.6), ((ms['text'] if ms else '').lower(), 1)])
            it.update(m=n['marks'], w=' '.join(words(n['text'] + ' ' + stem)))
            it['ns'] = [c for c in chain if c in nodes and needs_stem(nodes[c], n['text'])]
            refs = set(re.findall(r'part\s*\(([a-z])\)(?:\s*\(([ivx]+)\))?', n['text']))
            dep = []
            for a, b in refs:
                rid = f"{n['id'].split('.')[0]}.{a}" + (f'.{b}' if b else '')
                if rid != n['id'] and not n['id'].startswith(rid + '.') and any(x == rid or x.startswith(rid + '.') for x in nodes): dep.append(rid)
            if dep: it['d'] = sorted(set(dep))
            if ms:
                it['ms'] = dict(r=[[g['pg'], g['y0'], g['y1']] for g in ms['regions']], x=[ms['x0'], ms['x1']], l=[[L['pg'], L['x0'], L['y0'], L['x1'], L['y1']] for L in ms['labels']], m=ms['marks'])
                if ms.get('shared'): it['ms']['s'] = ms['shared']
                if ms['marks'] and ms['marks'] != n['marks'] and not ms.get('shared'): it['chk'] = 'marks differ in mark scheme'
            else: it['chk'] = 'no mark scheme row'
        items.append(it)
    # question-level bias: parts of one question usually share a topic
    byq = collections.defaultdict(collections.Counter)
    for n in r['nodes']:
        if n['leaf']: byq[n['id'].split('.')[0]].update(n['_sc'])
    for it in items:
        if 'm' not in it: continue
        n = nodes[it['id']]; qs = byq[it['id'].split('.')[0]]; qt = sum(qs.values()) or 1
        sc = collections.Counter(n['_sc'])
        for k, v in qs.items(): sc[k] += 2 * v / qt
        best = sorted(sc.items(), key=lambda x: -x[1]); top = best[0][1] if best else 0
        tg = [k for k, v in best if v >= max(2.5, top * 0.7)][:2] or ([best[0][0]] if best else [])
        conf = 'ok' if best and top >= 3 and (len(best) < 2 or best[1][1] < top * 0.8) else 'low'
        key = f"{code}|{it['id']}"
        if key in review:  # checked by hand
            rv = review[key]; tg = [t for t in names if t.split()[0] in rv] ; tg.sort(key=lambda t: rv.index(t.split()[0])); it['v'] = 1; conf = 'ok'
        it['t'] = tg
        if conf == 'low': it['lo'] = 1
        stats[(lv, conf)] += 1
        if conf == 'low': low.append((code, n['id'], [(k, round(v, 1)) for k, v in best[:3]], n['text'][:120]))
    # Paper 4 and test-your-program parts need the earlier parts of their question
    leafs = [x for x in items if 'm' in x]
    for i, it in enumerate(leafs):
        q = it['id'].split('.')[0]; prev = [x['id'] for x in leafs[:i] if x['id'].split('.')[0] == q]
        txt = nodes[it['id']]['text']
        if prev and (pid == 'p4' or re.match(r'^\(?[a-z]*\)?\s*\(?[ivx]*\)?\s*(test your program|amend|run your program|extend your program)', txt, re.I)):
            it['d'] = sorted(set(it.get('d', []) + prev))
    s, _, v = code.split('_')[1], None, code.split('_')[3]
    idx[code] = dict(lv=lv, p=pid, s=s, v=v, tot=r['total'], n=r['npages'], q=items, ms=mc if rows else None)
json.dump(idx, open(W + '/out/index.json', 'w'), separators=(',', ':'))
json.dump(low, open(W + '/out/low.json', 'w'), indent=0)
print({k: v for k, v in stats.items()}, os.path.getsize(W + '/out/index.json') // 1024, 'KB')
