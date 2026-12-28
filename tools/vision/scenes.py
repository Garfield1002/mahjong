"""
Made-up photos of tiles, for what the real photos aren't labelled with: the
four corners of every face, sideways tiles in calls, tile backs, stacked kans.
Tiles are boxes seen by a pinhole camera, faces are scans of real tiles.
"""
import glob, os, random
import cv2
import numpy as np
from common import *

TH = 4 / 3      # a face is 3:4
SIGN = np.float32([[-1, -1], [1, -1], [1, 1], [-1, 1]])


def canon(q):
    """Corners from the picture's own top left, clockwise: the detector finds the face, the reader its turn."""
    c = q - q.mean(0)
    k = max(range(4), key=lambda s: float((np.roll(c, -s, 0) * SIGN).sum()))
    return np.roll(q, -k, 0)


# photos of printed mats without tiles, about 135 px to a tile's width (MATS: only these files)
MATS = [cv2.imread(f) for f in sorted(glob.glob(f'{DATA}/mats/*.png')) if os.path.basename(f) in os.environ.get('MATS', os.path.basename(f)).split(',')]
MAT_SHARE = .3   # of the backgrounds, when there are any


def mat(h, w):
    """a piece of a printed mat, turned any way, at the size tiles have in these pictures"""
    r = random
    m = r.choice(MATS); s = np.exp(r.uniform(np.log(20), np.log(90))) / 135; a = r.uniform(0, 2 * np.pi)
    c, d = np.cos(a) * s, np.sin(a) * s; x, y = r.uniform(0, m.shape[1]), r.uniform(0, m.shape[0])
    if s < .6: m = cv2.resize(m, None, fx=s, fy=s, interpolation=cv2.INTER_AREA); x, y, c, d = x * s, y * s, c / s, d / s
    M = np.float32([[c, -d, w / 2 - c * x + d * y], [d, c, h / 2 - d * x - c * y]])
    return cv2.warpAffine(m, M, (w, h), borderMode=cv2.BORDER_REFLECT)


def background(h, w):
    r = random
    if MATS and r.random() < MAT_SHARE: return mat(h, w)
    base = np.array([[r.randint(40, 90), r.randint(70, 130), r.randint(10, 60)], [r.randint(70, 160), r.randint(40, 90), r.randint(10, 60)],
                     [r.randint(30, 110), r.randint(60, 150), r.randint(90, 190)], [r.randint(0, 255)] * 3, [r.randint(0, 255) for _ in range(3)]][r.randrange(5)], np.float32)
    im = np.tile(base, (h, w, 1))
    for _ in range(r.randint(0, 3)):  # grain at a few scales: cloth, wood, carpet
        sh, sw = max(2, h // r.choice([1, 2, 4, 16, 60])), max(2, w // r.choice([1, 2, 4, 16, 60]))
        n = np.random.randn(sh, sw, r.choice([1, 1, 3])).astype(np.float32)
        n = cv2.resize(n, (w, h), interpolation=r.choice([0, 1])).reshape(h, w, -1)
        im += n * r.uniform(3, 28)
    for _ in range(r.choice([0, 0, 1, 2, 5])):  # table edges, sticks, papers, a hand
        p = np.int32([[r.randint(-w // 2, w + w // 2), r.randint(-h // 2, h + h // 2)] for _ in range(r.randint(3, 4))])
        cv2.fillConvexPoly(im, cv2.convexHull(p), [r.randint(0, 255)] * 3 if r.random() < .5 else [r.randint(0, 255) for _ in range(3)], cv2.LINE_AA)
    return np.clip(im, 0, 255).astype(np.uint8)


def layout():
    """[(x, y, turn degrees, class or None)] in tile widths; y down, turn clockwise"""
    r = random
    T = []
    mode = r.choices(['hand', 'dora', 'scatter', 'pond'], [6, 2, 2, 1])[0]
    red = lambda c: RED[c] if c in RED and r.random() < .3 else c
    anyt = lambda: red(r.randrange(34)) if r.random() > .04 else OTHER
    j = lambda s: r.gauss(0, s)
    if mode == 'hand':
        loose = r.choice([.004, .01, .04])
        y = 0
        for _ in range(r.choice([1, 1, 1, 2, 2, 3])):
            x = 0
            n = r.randint(1, 14)
            hand = sorted(anyt() for _ in range(n)) if r.random() < .5 else [anyt() for _ in range(n)]
            for c in hand:
                T.append((x + .5, y + j(loose * 3), j(loose * 60), c)); x += 1 + abs(j(loose))
            if r.random() < .5:  # the winning tile, a little apart
                x += r.uniform(0, 1)
                if r.random() < .4: T.append((x + TH / 2, y + (TH - 1) / 2, r.choice([90, -90]) + j(2), anyt())); x += TH
                else: T.append((x + .5, y + r.choice([0, 0, -.6]) + j(.03), j(3), anyt())); x += 1
            for _ in range(r.choice([0, 0, 1, 2, 3, 4])):
                x += r.uniform(0, 1.2)
                k = r.choice(['chi', 'pon', 'kan', 'ankan'])
                a = r.randrange(34)
                if k == 'chi': a = r.randrange(3) * 9 + r.randrange(7); cs = [a, a + 1, a + 2]; r.shuffle(cs)
                else: cs = [a] * (3 if k == 'pon' else 4)
                cs = [red(c) for c in cs]
                if k == 'ankan':
                    if r.random() < .8: cs[0] = cs[3] = BACK
                    else: cs[1] = cs[2] = BACK
                side = -1 if k == 'ankan' else r.choice([0, len(cs) - 1, 1])
                for i, c in enumerate(cs):
                    if i == side:
                        T.append((x + TH / 2, y + (TH - 1) / 2 + j(.01), r.choice([90, -90]) + j(loose * 60), c))
                        if k == 'pon' and r.random() < .3: T.append((x + TH / 2, y + (TH - 1) / 2 - 1.01, r.choice([90, -90]) + j(1), red(a)))
                        x += TH + abs(j(loose))
                    else:
                        T.append((x + .5, y + j(loose), j(loose * 60), c)); x += 1 + abs(j(loose))
            y += TH + r.choice([.02, .1, .6, 1.5]) + abs(j(.1))
    elif mode == 'dora':
        n = r.randint(1, 7); shown = r.randint(1, min(5, n))
        rows = r.choice([1, 1, 2])
        for i in range(n):
            T.append((i + j(.01), 0, j(1), anyt() if i < shown else BACK))
            if rows == 2: T.append((i + j(.01), TH + .02, j(1), r.choice([BACK, anyt()]) if i < shown else BACK))
    elif mode == 'pond':
        for k in range(r.randint(2, 4)):
            x = 0; s = r.randrange(12)
            for i in range(6):
                t = 90 if i == s else 0
                w = TH if t else 1
                T.append((x + w / 2, k * (TH + .02) + (w - 1) / 2, t + j(1.5), anyt())); x += w + abs(j(.01))
    else:
        n = r.randint(2, 18); a = n ** .5 * r.uniform(1.6, 2.6)
        for _ in range(n * 3):
            x, y = r.uniform(0, a), r.uniform(0, a)
            if len(T) < n and all((x - t[0]) ** 2 + (y - t[1]) ** 2 > 2.6 for t in T):
                T.append((x, y, r.uniform(0, 360), anyt() if r.random() > .1 else BACK))
    if r.random() < .12:  # the whole lot upside down or on its side
        t = r.choice([90, 180, 180, 270]); c, s = {90: (0, 1), 180: (-1, 0), 270: (0, -1)}[t]
        T = [(x * c - y * s, x * s + y * c, d + t, k) for x, y, d, k in T]
    return T


def scene(up_by, H, W, zoomed=True):
    """-> image, quads (n,4,2) canonical order, classes, quarter turns"""
    r = random
    T = layout()
    rx, ry, rz = np.radians([r.uniform(-50, 58), r.gauss(0, 9), r.gauss(0, 5)])
    if r.random() < .15: rx = np.radians(r.gauss(0, 6))
    cx, sx, cy, sy, cz, sz = np.cos(rx), np.sin(rx), np.cos(ry), np.sin(ry), np.cos(rz), np.sin(rz)
    R = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]) @ np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    ctr = np.mean([t[:2] for t in T], 0); span = max(np.ptp([t[0] for t in T]), np.ptp([t[1] for t in T])) + 2
    dist = span * r.uniform(1.2, 4)
    thick = r.uniform(.6, .95); tw = r.uniform(.94, 1.0)
    proj = lambda p: (lambda q: np.stack([q[:, 0] / (1 + q[:, 2] / dist), q[:, 1] / (1 + q[:, 2] / dist)], 1))((p - [ctr[0], ctr[1], 0]) @ R.T)
    depth = lambda p: ((p - [ctr[0], ctr[1], 0]) @ R.T)[:, 2]
    items = []
    for x, y, d, c in T:
        a = np.radians(d); u = np.array([np.cos(a), np.sin(a)]); v = np.array([-u[1], u[0]])
        f = np.array([[x, y]] * 4) + np.outer(SIGN[:, 0] * tw / 2, u) + np.outer(SIGN[:, 1] * TH * tw / 2, v)
        lv = [proj(np.c_[f, np.full(4, -z)]) for z in (0, thick * .38, thick)]  # -z is toward the camera
        items.append((depth(np.c_[f, np.zeros(4)]).mean(), lv, c, d))
    # scale: tiles 20-80 px wide; keep a random tile in view
    face_w = np.median([np.linalg.norm(i[1][2][1] - i[1][2][0]) for i in items])
    allp = np.concatenate([i[1][2] for i in items]); ext = np.ptp(allp, 0)
    s = np.exp(r.uniform(np.log(20), np.log(80))) / face_w
    if r.random() < .6: s = np.clip(min(W / ext[0], H / ext[1]) * r.uniform(.75, 1.05), 18 / face_w, 110 / face_w)
    mid = (allp.max(0) + allp.min(0)) / 2
    slack = np.maximum(0, ext * s - [W, H]) / 2 + 12
    off = np.array([W / 2, H / 2]) - mid * s + [r.uniform(-1, 1) * slack[0], r.uniform(-1, 1) * slack[1]]
    im = background(H, W)
    body = np.array([r.uniform(170, 235)] * 3) * [r.uniform(.72, 1), r.uniform(.93, 1), 1]
    backc = np.array([[r.randint(0, 255) for _ in range(3)], [40, 160, 235], [190, 110, 30], [70, 140, 40], [30, 30, 30], [200, 190, 90]][r.randrange(6)], float)
    if backc.min() > 150 and np.ptp(backc) < 60: backc[r.randrange(3)] = r.randint(0, 90)  # a back is never white: that's a plain haku
    sets = r.randrange(1000)
    items.sort(key=lambda i: -i[0])
    Q, C, K = [], [], []
    shadow = r.uniform(0, .5)
    if shadow > .1:
        m = np.zeros((H, W), np.float32); o = np.array([r.uniform(-.3, .3), r.uniform(-.1, .4)]) * s * face_w
        for _, lv, _, _ in items: cv2.fillConvexPoly(m, np.int32(lv[0] * s + off + o), 1.0)
        im = (im * (1 - shadow * cv2.GaussianBlur(m, (0, 0), max(1, .08 * s * face_w)))[..., None]).astype(np.uint8)
    warm = r.random() < .5
    for _, lv, c, d in items:
        lo, md, tp = [l * s + off for l in lv]
        if tp.max(0).min() < -5 or tp[:, 0].min() > W + 5 or tp[:, 1].min() > H + 5: continue
        shade = r.uniform(.6, .95)
        low, high = (body, backc) if c == BACK else (backc, body)
        cv2.fillConvexPoly(im, cv2.convexHull(np.int32(np.r_[lo, md] * 16)), (low * shade).tolist(), cv2.LINE_AA, 4)
        cv2.fillConvexPoly(im, cv2.convexHull(np.int32(np.r_[md, tp] * 16)), (high * shade).tolist(), cv2.LINE_AA, 4)
        if c == BACK:
            face = np.empty((160, 120, 3), np.uint8); face[:] = backc.clip(0, 255)
            if r.random() < .3: face[::r.choice([6, 9])] = (backc * .8).clip(0, 255)
        else:
            pool = up_by[c] if c in up_by else up_by[c]
            face = pool[(sets * 7 + c) % len(pool)] if r.random() < .7 else r.choice(pool)
            if c >= 34 and c < 37 and r.random() < .5: face = redden(r.choice(up_by[{34: 4, 35: 13, 36: 22}[c]]))
            if c == 31 and r.random() < .45: face = np.full((160, 120, 3), 245, np.uint8); face = (face * (body / body.max())).astype(np.uint8)  # plain, as most riichi sets have it
            elif warm: face = (face * (body / body.max())).astype(np.uint8)
        x0, y0 = np.maximum(np.floor(tp.min(0)).astype(int) - 1, 0); x1, y1 = np.minimum(np.ceil(tp.max(0)).astype(int) + 2, [W, H])
        if x1 - x0 > 2 and y1 - y0 > 2:
            k = max(1., min(4., 120 / max(4, np.linalg.norm(tp[1] - tp[0]))))
            fs = cv2.resize(face, (max(8, int(120 / k)), max(8, int(160 / k))), interpolation=cv2.INTER_AREA)
            fh, fw = fs.shape[:2]
            M = cv2.getPerspectiveTransform(np.float32([[0, 0], [fw, 0], [fw, fh], [0, fh]]), np.float32(tp - [x0, y0]))
            wrp = cv2.warpPerspective(fs, M, (int(x1 - x0), int(y1 - y0)), borderMode=cv2.BORDER_REPLICATE)
            mk = np.zeros((fh, fw), np.uint8); rd = max(1, int(fw * .09)); cv2.rectangle(mk, (rd, 0), (fw - rd, fh), 255, -1); cv2.rectangle(mk, (0, rd), (fw, fh - rd), 255, -1)
            for a, b in ((rd, rd), (fw - rd - 1, rd), (rd, fh - rd - 1), (fw - rd - 1, fh - rd - 1)): cv2.circle(mk, (a, b), rd, 255, -1)
            al = (cv2.warpPerspective(mk, M, (int(x1 - x0), int(y1 - y0))) / 255.)[..., None]
            im[y0:y1, x0:x1] = im[y0:y1, x0:x1] * (1 - al) + wrp * al
        cc = tp.mean(0)
        if 0 <= cc[0] < W and 0 <= cc[1] < H:
            cq = canon(np.float32(tp)); t = int(np.argmin([np.abs(np.roll(cq, -k, 0) - tp).sum() for k in range(4)]))
            Q.append(cq); C.append(c); K.append(t)  # t: the face's own top left is the canonical corner t
    return photometric(im, .9, gray=.04), np.array(Q, np.float32).reshape(-1, 4, 2), np.array(C, int), np.array(K, int)


def by_class(up):
    d = {}
    for im, c in up: d.setdefault(c, []).append(im)
    return d


if __name__ == '__main__':
    random.seed(3); np.random.seed(3)
    ub = by_class(load_upright()); out = []
    import time; t = time.time()
    for _ in range(12):
        im, Q, C, K = scene(ub, 320, 448)
        for q, k in zip(Q, K):
            cv2.polylines(im, [np.int32(q)], True, (0, 0, 255), 1); cv2.circle(im, tuple(map(int, q[k])), 3, (255, 0, 0), -1)
        out.append(im)
    print((time.time() - t) / 12)
    cv2.imwrite(f'{WORK}/scenes.jpg', np.vstack([np.hstack(out[i:i + 4]) for i in range(0, 12, 4)]))
