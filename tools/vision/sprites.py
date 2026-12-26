"""
Step 1b. Cut real tile faces, set upright, for the made-up scenes. Only from
photos whose row lies level, where the label's box hugs the face.
Red fives are labelled as plain fives: tell them apart by ink. A plain five
always has some dark/green/blue ink; a red one has none.
Writes work/sprites.pkl [(img 120x160, cls)] and work/red.pkl {(photo, tile)}
"""
import pickle, sys
import cv2, numpy as np
from concurrent.futures import ProcessPoolExecutor
from common import *


def upright(im, turn, mirror):
    if mirror: im = im[:, ::-1]; turn = -turn % 4
    return np.rot90(im, turn).copy()


def red_ink(im):
    """share of the ink that is red (None when there's no telling)"""
    im = cv2.resize(im, (60, 80), interpolation=cv2.INTER_AREA)[8:-8, 7:-7].astype(np.float32)
    wb = np.percentile(im.reshape(-1, 3), 85, axis=0); im = np.clip(im / np.maximum(wb, 40), 0, 1.1)
    d = 1 - im.min(2)
    ink = d > max(.3, np.percentile(d, 97) * .55)
    if ink.mean() < .04 or ink.mean() > .7: return None
    b, g, r = im[ink].T
    if np.median(np.abs(r - (b + g) / 2)) < .06 and np.percentile(r - np.maximum(b, g), 95) < .12: return None  # a grey photo
    return float((r - np.maximum(b, g) > .13).mean())


def job(p):
    im = cv2.imread(p['file']); out = []
    b = np.float32(p['boxes']); c = b[:, :2] + b[:, 2:] / 2
    for k, (x, y, w, h) in enumerate(p['boxes']):
        cl = p['cls'][k]
        if p['margin'] < 3 or cl == OTHER or min(w, h) < 24: continue
        d = c - c[k]; n = np.linalg.norm(d, axis=1); n[k] = 1e9; j = n.argmin()
        level = len(b) > 2 and n[j] < 1.6 * max(w, h) and min(abs(d[j])) < .035 * n[j]
        five = cl in RED
        if not (level or five): continue
        x0, y0 = int(max(0, x)), int(max(0, y))
        t = upright(im[y0:int(y + h), x0:int(x + w)], p['turn'][k], p['mirror'])
        r = red_ink(t) if five else None
        ok = p['conf'][k] > (.4 if cl in SYM180 else .9) and level and t.shape[0] > t.shape[1] and min(w, h) > 38
        if not (ok or five): continue
        out.append((k, cl, r, ok, cv2.resize(t, (120, 160), interpolation=cv2.INTER_AREA)))
    return out


if __name__ == '__main__':
    P = pickle.load(open(f'{WORK}/oriented.pkl', 'rb'))
    tr = [i for i, p in enumerate(P) if '/train/' in p['file']]
    with ProcessPoolExecutor(32) as ex: R = list(ex.map(job, P, chunksize=16))
    rng = random.Random(0); red = {}; pool = {}
    for i, r in enumerate(R):
        for k, cl, f, ok, t in r:
            if cl in RED and f is not None: red[(P[i]['file'], k)] = f
            if ok and '/train/' in P[i]['file'] and not (cl in RED and (f is None or f > .5)): pool.setdefault(cl, []).append(t)
            if cl in RED and f is not None and f > .93 and '/train/' in P[i]['file']: pool.setdefault(RED[cl], []).append(t)
    sp = []
    for c in sorted(pool):
        rng.shuffle(pool[c]); sp += [(t, c) for t in pool[c][:150]]; print(NAMES[c], len(pool[c]), end='  ')
    pickle.dump(sp, open(f'{WORK}/sprites.pkl', 'wb')); pickle.dump(red, open(f'{WORK}/red.pkl', 'wb'))
    v = np.array(list(red.values())); print('\nred share histogram', np.histogram(v, 10, (0, 1))[0])
    items = [(f, cl, t) for r in R for k, cl, f, ok, t in r if cl in RED and f is not None]
    rows = []
    for c in RED:
        s = sorted([x for x in items if x[1] == c], key=lambda x: -x[0])
        hi = [x for x in s if x[0] > .6]; print(NAMES[c], len(s), 'share>.6:', len(hi))
        pick = [hi[int(q)] for q in np.linspace(0, len(hi) - 1, 56)] if len(hi) > 56 else hi
        for a in range(0, len(pick), 28):
            r = [cv2.putText(cv2.resize(x[2], (48, 64)), f'{x[0]:.2f}', (2, 62), 0, .35, (255, 0, 0), 1) for x in pick[a:a + 28]]
            rows.append(np.hstack(r + [np.zeros((64, 48, 3), np.uint8)] * (28 - len(r))))
    cv2.imwrite(f'{WORK}/reds.jpg', np.vstack(rows))
    sh = [np.hstack([cv2.resize(t, (48, 64)) for t in ([x for x, cc in sp if cc == c][:28] + [np.zeros((160, 120, 3), np.uint8)] * 28)[:28]]) for c in range(0, 37, 3)]
    cv2.imwrite(f'{WORK}/sprites.jpg', np.vstack(sh))
