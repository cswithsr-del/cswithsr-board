# prints O Level Paper 1 (or any level/paper) parts with tags, for hand review
import json, re, sys
W, lv, pp = sys.argv[1], sys.argv[2], sys.argv[3]
idx = json.load(open(W + '/out/index.json')); raw = json.load(open(W + '/out/raw.json'))
L = []
for code, P in sorted(idx.items()):
    if P['lv'] != lv or P['p'] != pp: continue
    nodes = {n['id']: n for n in raw[code]['nodes']}
    for it in P['q']:
        if 'm' not in it: continue
        t = nodes[it['id']]['text']; t = re.sub(r'\.{3,}', '', t); t = re.sub(r'\s+', ' ', t); t = re.sub(r'^\d+\s*', '', t)
        if len(t) < 60 and '.' in it['id']: t = nodes[it['id'].split('.')[0]]['text'][:50] + ' » ' + t
        L.append(f"{code[5:8]}{code[-2:]}|{it['id']}|{','.join(x.split()[0] for x in it['t'])}|{t[:85]}")
open(W + f'/{lv}{pp}.txt', 'w').write('\n'.join(L)); print(len(L))
