# usage: python3 match.py OUT_DIR  -> lists question parts whose mark scheme row is missing or disagrees
import json, sys
raw = json.load(open(sys.argv[1] + '/raw.json')); bad = {}
for c, r in raw.items():
    if '_qp_' not in c: continue
    mc = c.replace('_qp_', '_ms_')
    if mc not in raw: bad[c] = ['no mark scheme']; continue
    rows = raw[mc]['rows']; w = []
    for n in r['nodes']:
        if not n['leaf']: continue
        k = n['id']
        if k in rows:
            if rows[k]['marks'] != n['marks'] and not rows[k].get('shared'): w.append(f"{k} marks qp {n['marks']} ms {rows[k]['marks']}")
        else:
            par = k.rsplit('.', 1)[0] if '.' in k else None
            w.append(f"{k} only parent {par} in ms" if par in rows else f"{k} missing in ms")
    if w: bad[c] = w
for c, w in bad.items(): print(c, len(w), w[:5])
print(len(bad))
