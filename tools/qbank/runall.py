# usage: python3 runall.py PAPERS_ROOT OUT_DIR   -> OUT_DIR/raw.json (segmentation of every paper)
import glob, json, os, sys, warnings
warnings.filterwarnings('ignore')
from seg import qp, ms, clean_code
U, OUT = sys.argv[1], sys.argv[2]
files = sorted(glob.glob(U + '/*/*/*.pdf'))
res = {}
for f in files:
    c = clean_code(f)
    if not ('_qp_' in c or '_ms_' in c): continue
    try: r = qp(f) if '_qp_' in c else ms(f)
    except Exception as e: r = {'warn': ['CRASH ' + repr(e)]}
    r['file'] = os.path.relpath(f, U); res[c] = r
    if r['warn']: print(c, len(r['warn']), r['warn'][:4])
json.dump(res, open(OUT + '/raw.json', 'w'))
print('papers', len(res), 'with warnings', sum(1 for r in res.values() if r['warn']))
