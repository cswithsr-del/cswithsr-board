# Splits Cambridge question papers and mark schemes into questions, parts and sub-parts.
# Output per paper: nodes with crop regions (normalised page coordinates), text, marks,
# and a list of warnings. Nothing is guessed silently: every doubt goes into 'warn'.
# Builder-side tool only: run on a computer that has the papers. Paper content never goes into the repo.
import pymupdf as fitz, re, json, sys, os

ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii']
ROMS = set(ROMAN)
LET = 'abcdefghijklmnop'
NOTE = re.compile(r'^(Question \d+ (starts|continues) on (the )?(next|following|page)|This question (starts|continues)|\[?Turn over|BLANK PAGE|\.?\s*Continued on|Additional page)', re.I)


def spans(page):
    M = page.rotation_matrix; out = []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            for s in l['spans']:
                t = s['text']
                if not t.strip(): continue
                r = fitz.Rect(s['bbox']) * M
                lead = len(t) - len(t.lstrip())  # the box includes leading spaces: start at the first letter
                x0 = r.x0 + (fitz.get_text_length(t[:lead], fontname='helv', fontsize=s['size']) if lead and page.rotation == 0 else 0)
                out.append(dict(x0=x0, y0=r.y0, x1=r.x1, y1=r.y1, t=t.strip(),
                                bold=('Bold' in s['font'] or s['flags'] & 16 > 0), size=s['size'], font=s['font']))
    return out


def graphics(page):
    M = page.rotation_matrix; out = []
    for d in page.get_drawings():
        if (d.get('fill_opacity') or 1) < 0.5 or (d.get('stroke_opacity') or 1) < 0.5: continue  # faint watermark paths
        r = d['rect'] * M
        if r.width > 0.3 or r.height > 0.3: out.append(r)
    for im in page.get_image_info():
        out.append(fitz.Rect(im['bbox']) * M)
    return out


def clean_code(fn):
    return re.sub(r'\s*\(\d+\)$', '', os.path.basename(fn)[:-4])  # e.g. 0478_s24_qp_11


# ---------------------------------------------------------------- question papers
def body_bounds(sp, H, gr=(), W=595):
    top = 48
    # page furniture at the top: page number, barcode, its digits, corner marks
    for s in sp:
        if s['y0'] < 80 and (re.fullmatch(r'\d{1,2}', s['t']) and abs((s['x0'] + s['x1']) / 2 - W / 2) < 40 or not s['t'].isprintable() or 'AllAndNone2' in s['font'] or re.fullmatch(r'\*\s*\d{10,}\s*\*', s['t'])):
            top = max(top, s['y1'] + 2)
    for g in gr:
        if g.y1 < 60: top = max(top, g.y1 + 2)
    foot = [s['y0'] for s in sp if s['y0'] > H - 70 and (s['size'] < 9 or s['t'].startswith('[Turn over') or 'UCLES' in s['t'])]
    bot = min(foot) - 3 if foot else H - 50
    for s in sp:  # last page: copyright notice
        if s['t'].startswith('Permission to reproduce') or s['t'].startswith('To avoid the issue of disclosure'):
            bot = min(bot, s['y0'] - 6)
    return top, bot


def qp(fn):
    d = fitz.open(fn); warn = []
    m = re.search(r'total mark for this paper is (\d+)', d[0].get_text())
    total = int(m.group(1)) if m else None
    if total is None: warn.append('no total on cover')
    pages = []
    for i, p in enumerate(d):
        W, H = p.rect.width, p.rect.height
        sp = spans(p); gr = graphics(p)
        top, bot = body_bounds(sp, H, gr, W)
        sp = [s for s in sp if s['t'].isprintable() and 'AllAndNone2' not in s['font'] and not NOTE.search(s['t'])]
        body = [s for s in sp if top < s['y0'] < bot]
        txt = ' '.join(s['t'] for s in body)
        blank = i == 0 or len(body) == 0 or (('BLANK PAGE' in txt) and len(body) < 4) \
            or txt.startswith('Additional page') or 'If you use the following lined page' in txt
        pages.append(dict(sp=body, gr=[g for g in gr if g.y0 > top - 2 and g.y1 < bot + 2], top=top, bot=bot, W=W, H=H, blank=blank))
    # label candidates
    marks = []; rom = '|'.join(ROMAN)
    for pi, pg in enumerate(pages):
        if pg['blank']: continue
        for s in pg['sp']:
            t = s['t']
            fn = 'hebo' if s['bold'] else 'helv'
            tl = lambda txt, s=s, fn=fn: fitz.get_text_length(txt, fontname=fn, fontsize=s['size'])
            w = lambda lab, s=s: dict(s, x1=s['x0'] + tl(lab) + 0.5)
            at = lambda i, lab, s=s: dict(s, x0=s['x0'] + tl(t[:i]), x1=s['x0'] + tl(t[:i]) + tl(lab) + 0.5)
            mq = re.match(r'(\d{1,2})(?=\s|$)', t)
            if 44 <= s['x0'] <= 56 and mq:
                marks.append(dict(kind='q', v=int(mq.group(1)), pg=pi, y=s['y0'], box=w(mq.group(1))))
                i0 = len(t) - len(t[mq.end():].lstrip()); rest = t[i0:]; m = re.match(r'\(([a-z])\)(?=\s|$)', rest)
                if m: marks.append(dict(kind='p', v=m.group(1), pg=pi, y=s['y0'] + 0.01, box=at(i0, m.group(0))))
                continue
            m = re.match(r'\(([a-z])\)(?=\s|$)', t)
            if m and 64 <= s['x0'] <= 86:
                marks.append(dict(kind='p', v=m.group(1), pg=pi, y=s['y0'], box=w(m.group(0))))
                i0 = len(t) - len(t[m.end():].lstrip()); rest = t[i0:]
                m2 = re.match(r'\((' + rom + r')\)(?=\s|$)', rest)
                if m2: marks.append(dict(kind='s', v=m2.group(1), pg=pi, y=s['y0'] + 0.01, box=at(i0, m2.group(0))))
                continue
            m = re.match(r'\((' + rom + r')\)(?=\s|$)', t)
            if m and 86 <= s['x0'] <= 112:
                marks.append(dict(kind='s', v=m.group(1), pg=pi, y=s['y0'], box=w(m.group(0))))
    marks.sort(key=lambda m: (m['pg'], m['y'], m['box']['x0']))
    # accept labels only in sequence (1, 2, 3 / (a), (b) / (i), (ii))
    nodes = []; q = p_ = None; expq = 1; lastsub = None
    for m in marks:
        if m['kind'] == 'q':
            if m['v'] != expq:
                warn.append(f"skipped number {m['v']} at page {m['pg']+1} (expected question {expq})"); continue
            expq = m['v'] + 1; q = m['v']; p_ = None; lastsub = None; m['id'] = f'{q}'
        elif m['kind'] == 'p':
            if q is None: continue
            exp = LET[0] if p_ is None else LET[LET.index(p_) + 1]
            if m['v'] != exp:
                warn.append(f"skipped ({m['v']}) in Q{q} at page {m['pg']+1} (expected ({exp}))"); continue
            p_ = m['v']; lastsub = None; m['id'] = f'{q}.{p_}'
        else:
            if p_ is None:
                warn.append(f"skipped ({m['v']}) in Q{q}: no part yet"); continue
            exp = ROMAN[0] if lastsub is None else ROMAN[ROMAN.index(lastsub) + 1]
            if m['v'] != exp:
                warn.append(f"skipped ({m['v']}) in Q{q}({p_}) (expected ({exp}))"); continue
            lastsub = m['v']; m['id'] = f'{q}.{p_}.{m["v"]}'
        nodes.append(m)
    lastpg = max((i for i, pg in enumerate(pages) if not pg['blank']), default=0)

    def region(a, b):  # a=(pg,y) inclusive, b=(pg,y) exclusive
        out = []
        for pi in range(a[0], b[0] + 1):
            pg = pages[pi]
            if pg['blank']: continue
            y0 = a[1] - 3 if pi == a[0] else pg['top']
            y1 = b[1] - 3 if pi == b[0] else pg['bot']
            if y1 - y0 < 4: continue
            sp = [s for s in pg['sp'] if y0 - 1 <= (s['y0'] + s['y1']) / 2 < y1 + 2]
            gr = [g for g in pg['gr'] if g.y0 >= y0 - 2 and g.y1 <= y1 + 4 and g.height < 700]
            if not sp and not gr: continue
            ys = [s['y0'] for s in sp] + [g.y0 for g in gr]; ye = [s['y1'] for s in sp] + [g.y1 for g in gr]
            cy0 = max(y0, min(ys) - 3); cy1 = min(max(y1, max(ye) + 2), max(ye) + 4)
            out.append(dict(pg=pi, y0=round(cy0 / pg['H'], 4), y1=round(cy1 / pg['H'], 4), sp=sp))
        return out
    endpos = (lastpg, pages[lastpg]['bot'] + 3)
    for k, n in enumerate(nodes):
        nxt = nodes[k + 1] if k + 1 < len(nodes) else None
        n['own'] = region((n['pg'], n['y']), (nxt['pg'], nxt['y']) if nxt else endpos)
    out = []
    for n in nodes:
        txt = []; mk = []
        for r in n['own']:
            W = pages[r['pg']]['W']
            for s in r['sp']:
                mm = re.search(r'(?:^|[\s.])\[(\d{1,2})\]$', s['t'])
                if mm and s['x1'] > W * 0.85 and (s['x0'] > W * 0.88 or '..' in s['t']):
                    mk.append(int(mm.group(1))); t = s['t'][:mm.start()].strip(' .')
                    if t: txt.append(t)
                    continue
                txt.append(s['t'])
            r.pop('sp')
        H = pages[n['pg']]['H']; W = pages[n['pg']]['W']; bx = n['box']
        lab = dict(pg=n['pg'], x0=round((bx['x0'] - 1) / W, 4), y0=round((bx['y0'] - 1) / H, 4), x1=round((bx['x1'] + 1) / W, 4), y1=round((bx['y1'] + 1) / H, 4))
        out.append(dict(id=n['id'], kind=n['kind'], regions=n['own'], label=lab, marks=sum(mk), nmarks=len(mk), text=' '.join(txt)))
    for o in out:
        o['leaf'] = not any(x['id'].startswith(o['id'] + '.') for x in out)
        if o['leaf'] and o['marks'] == 0: warn.append(f"{o['id']} has no marks")
        if not o['leaf'] and o['marks']: warn.append(f"{o['id']} stem has marks [{o['marks']}]")
        if not o['regions'] and o['leaf']: warn.append(f"{o['id']} empty region")
    tot = sum(o['marks'] for o in out)
    if total and tot != total: warn.append(f'marks add to {tot}, cover says {total}')
    return dict(total=total, nodes=out, warn=warn, npages=d.page_count)


# ---------------------------------------------------------------- mark schemes
def parse_label(t):
    """'5(b)(ii)' -> ['5.b.ii'];  '5(b(iii)' -> ['5.b.iii'];  '5(b)(ii)-(iii)' -> both;  '3(a)-(c)' -> a, b, c."""
    t = t.replace(' ', '').replace('–', '-').replace('—', '-')
    m = re.fullmatch(r'(\d{1,2})((?:[(),\-&]|and|[a-z]{1,4})*)', t)
    if not m: return None
    q, rest = m.group(1), m.group(2)
    toks = re.findall(r'[a-z]+|-|&|,', rest.replace('and', '&'))
    part = None; keys = []; rng = False; prev = None
    for tok in toks:
        if tok in '-&,': rng = tok == '-'; continue
        if part is None and len(tok) == 1 and tok not in ('i', 'v', 'x') or (part is None and tok in LET and not keys):
            part = tok; cur = f'{q}.{tok}'
            keys.append(cur); prev = cur; rng = False; continue
        if tok in ROMS and part is not None:
            cur = f'{q}.{part}.{tok}'
            if keys and keys[-1] == f'{q}.{part}': keys.pop()
            if rng and prev and prev.count('.') == 2:
                for r in ROMAN[ROMAN.index(prev.split('.')[-1]) + 1:ROMAN.index(tok)]: keys.append(f'{q}.{part}.{r}')
            keys.append(cur); prev = cur; rng = False; continue
        if len(tok) == 1 and tok in LET:  # another part letter, e.g. (a)-(c) or (a)(ii)-(b)
            if rng and prev and prev.count('.') == 1:
                for c in LET[LET.index(prev[-1]) + 1:LET.index(tok)]: keys.append(f'{q}.{c}')
            part = tok; cur = f'{q}.{tok}'; keys.append(cur); prev = cur; rng = False; continue
        return None
    return keys or [q]


def ms(fn):
    d = fitz.open(fn); warn = []; rows = []; lay = None
    for pi, p in enumerate(d):
        W, H = p.rect.width, p.rect.height
        sp = spans(p)
        foot = [s['y0'] for s in sp if s['y0'] > H - 70 and s['size'] < 9]
        bot = (min(foot) - 4) if foot else H - 40
        sp = [s for s in sp if s['y0'] < bot and s['t'].isprintable()]
        heads = [s for s in sp if s['t'] == 'Question' and s['bold']]
        if heads:
            mkh = [s for s in sp if s['t'] == 'Marks' and s['bold']]
            lay = dict(cx=heads[0]['x0'], mx=mkh[0]['x0'] if mkh else W * 0.85, W=W)
            top = sorted(h['y1'] for h in heads)[0] + 4
        elif lay and abs(lay['W'] - W) < 5 and pi > 0:  # continuation page without a header row
            body = [s for s in sp if s['y0'] > 45]
            if not body: continue
            top = min(s['y0'] for s in body) - 2
        else:
            continue
        cx, mx = lay['cx'], lay['mx']
        gra = graphics(p)
        col = sorted([s for s in sp if cx - 6 <= s['x0'] <= cx + 45 and s['y0'] > top - 2 and not (s['bold'] and s['t'] == 'Question')], key=lambda s: s['y0'])
        labs = []; i = 0
        while i < len(col):
            s = col[i]; t = s['t'].replace(' ', ''); j = i + 1
            while j < len(col) and col[j]['y0'] - col[j - 1]['y0'] < 16 and re.fullmatch(r'[(),\-–&a-z]+', col[j]['t'].replace(' ', '')) and parse_label(t + col[j]['t'].replace(' ', '')):
                t += col[j]['t'].replace(' ', ''); j += 1
            keys = parse_label(t) if not s['bold'] or re.match(r'\d', t) else None
            if keys and not (len(keys) == 1 and '.' not in keys[0] and s['bold']): labs.append(dict(t=t, y=s['y0'], keys=keys, s=s))
            i = j
        heady = [h['y0'] for h in heads]
        for k, L in enumerate(labs):
            ends = [x['y'] for x in labs[k + 1:]] + [h for h in heady if h > L['y'] + 2]
            y1 = min(ends) - 3 if ends else bot
            sps = [s for s in sp if L['y'] - 2 <= s['y0'] < y1]
            gy = [g.y1 for g in gra if g.y0 >= L['y'] - 2 and g.y1 <= y1 + 2 and g.height < H * 0.6]
            if sps: y1 = min(y1, max([s['y1'] for s in sps] + gy) + 6)
            mk = [int(s['t']) for s in sps if mx - 10 <= s['x0'] <= mx + 45 and re.fullmatch(r'\d{1,2}', s['t'])]
            rows.append(dict(keys=L['keys'], pg=pi, y0=round((L['y'] - 3) / H, 4), y1=round(y1 / H, 4), marks=mk,
                             lab=dict(pg=pi, x0=round((L['s']['x0'] - 1) / W, 4), y0=round((L['s']['y0'] - 1) / H, 4), x1=round((L['s']['x1'] + 1) / W, 4), y1=round((L['s']['y1'] + 1) / H, 4)),
                             x0=round((cx - 5) / W, 4), x1=round((W - 36) / W, 4), text=' '.join(s['t'] for s in sps if s['x0'] > cx + 45)))
        # rows that run on from the previous page
        firsty = labs[0]['y'] if labs else bot
        sps = [s for s in sp if top <= s['y0'] < firsty - 3]
        prev = [r for r in rows if r['pg'] < pi]
        if sps and prev:
            r = prev[-1]
            r.setdefault('cont', []).append(dict(pg=pi, y0=round(top / H, 4), y1=round((firsty - 3) / H, 4)))
            r['marks'] += [int(s['t']) for s in sps if mx - 10 <= s['x0'] <= mx + 45 and re.fullmatch(r'\d{1,2}', s['t'])]
            r['text'] += ' ' + ' '.join(s['t'] for s in sps if s['x0'] > cx + 45)
    out = {}
    for r in rows:
        regs = [dict(pg=r['pg'], y0=r['y0'], y1=r['y1'])] + r.get('cont', [])
        gk = '+'.join(r['keys'])
        for key in r['keys']:
            if key in out:
                o = out[key]; o['regions'] += regs; o['marks'] = max(o['marks'], sum(r['marks'])); o['text'] += ' ' + r['text']; o['labels'].append(r['lab']); continue
            out[key] = dict(regions=list(regs), x0=r['x0'], x1=r['x1'], label=r['lab'], labels=[r['lab']], marks=sum(r['marks']), text=r['text'], shared=gk if len(r['keys']) > 1 else None)
    return dict(rows=out, warn=warn)


if __name__ == '__main__':
    r = qp(sys.argv[1]) if '_qp_' in sys.argv[1] else ms(sys.argv[1])
    print(json.dumps(r, indent=1)[:4000]); print(r['warn'])
