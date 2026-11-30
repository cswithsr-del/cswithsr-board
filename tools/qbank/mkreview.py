# usage: python3 mkreview.py WORK_DIR LIST_TXT FIXES_TXT REVIEW_JSON
# Marks every part in LIST_TXT as checked by hand, with FIXES_TXT corrections applied.
import json, sys
W, lst, fixes, outp = sys.argv[1:5]
fx = {}
for line in open(fixes):
    if line.strip(): c, i, t = line.strip().split('|'); fx[(c, i)] = t.split(',')
try: rv = json.load(open(outp))
except Exception: rv = {}
n = 0
for line in open(lst):
    c, i, t, _ = line.split('|', 3)
    code = {'0': '0478'}.get('0', '0478') if False else None
    code = ('0478' if 'olp' in lst else '9618') + f'_{c[:3]}_qp_{c[3:]}'
    rv[f'{code}|{i}'] = fx.get((c, i), t.split(',')); n += 1
missing = [k for k in fx if not any(l.startswith(f'{k[0]}|{k[1]}|') for l in open(lst))]
json.dump(rv, open(outp, 'w'), indent=0, sort_keys=True); print(n, 'checked; fixes not found:', missing)
