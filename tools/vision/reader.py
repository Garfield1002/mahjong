"""
Step 3. The reader: one straightened face in, which tile it is and which way up.
Trained on faces cut from the real photos by the finder's corners (mirrored
photos flipped back), topped up with made-up scenes for what the photos lack:
red fives, backs, sideways tiles, plain hakus, things that aren't tiles.
"""
import os, pickle, random, sys, time
import cv2, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from concurrent.futures import ProcessPoolExecutor
from common import *
import scenes
from detector import conv, DS, Detector, decode, tt

S, C0, PAD = 64, 88, .2   # net input; cached cut-outs, with this much extra round the face
MARGIN = .06              # what the net sees beyond the corners


class Reader(nn.Module):
    def __init__(s):
        super().__init__()
        s.f = nn.Sequential(conv(3, 32, 3, 2), conv(32, 64, 3, 2), DS(64, 64), DS(64, 128, 2), DS(128, 128), DS(128, 128), DS(128, 224, 2), DS(224, 224), conv(224, 96, 1))
        s.drop = nn.Dropout(.25)
        s.out = nn.Linear(96 * 16, NC + 4)
    def forward(s, x): return s.out(s.drop(s.f(x).flatten(1)))


def cut(im, q, size, pad):
    """straighten a face (corners q) with `pad` of its size around it"""
    a = size * pad / (1 + 2 * pad); b = size - a
    n = min(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[1])); k = n * (1 + 2 * pad) / size
    if k > 1.6:  # shrink first: warping skips pixels
        x0, y0 = np.maximum(np.floor(q.min(0) - n * .4), 0).astype(int); x1, y1 = np.ceil(q.max(0) + n * .4).astype(int)
        im = im[y0:y1, x0:x1]
        if im.size == 0: return np.zeros((size, size, 3), np.uint8)
        im = cv2.resize(im, None, fx=1 / k, fy=1 / k, interpolation=cv2.INTER_AREA); q = (q - [x0, y0]) / k
    M = cv2.getPerspectiveTransform(np.float32(q), np.float32([[a, a], [b, a], [b, b], [a, b]]))
    return cv2.warpPerspective(im, M, (size, size), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def find(net, im, tile):
    """corners in im's pixels, looking with tiles about `tile` px wide shrunk to ~38"""
    s = min(1.5, 38 / tile); a = cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA if s < 1 else 1)
    h, w = a.shape[:2]; H, W = (h + 31) // 32 * 32, (w + 31) // 32 * 32
    b = np.zeros((H, W, 3), np.uint8); b[:h, :w] = a
    with torch.no_grad(): o = net(tt(b[None]))[0].numpy()
    return [(p, q / s) for p, q in decode(o)]


def init(): 
    global NET
    torch.set_num_threads(1); NET = Detector(); NET.load_state_dict(torch.load(f'{WORK}/detector.pt')); NET.eval()


def photo_job(p):
    im = cv2.imread(p['file']); B = np.float32(p['boxes'])
    f = find(NET, im, float(np.median(np.minimum(B[:, 2], B[:, 3])))); X, Y = [], []
    for k, (x, y, w, h) in enumerate(B):
        best = None
        for s, q in f:
            x0, y0 = q.min(0); x1, y1 = q.max(0)
            i = max(0, min(x + w, x1) - max(x, x0)) * max(0, min(y + h, y1) - max(y, y0)); u = i / (w * h + (x1 - x0) * (y1 - y0) - i)
            if u > .55 and (best is None or u > best[0]): best = (u, q)
        if best is None or p['margin'] < 2: continue
        c = cut(im, best[1], C0, PAD); t = p['turn'][k]
        if p['mirror']: c = c[:, ::-1]; t = -t % 4
        X.append(c); r = RD.get((p['file'], k), -1) if p['cls'][k] in RED else 0
        Y.append((p['cls'][k], t, p['conf'][k] * 100, 100 * r))
    return (np.stack(X), np.array(Y)) if X else None


def warp_aug(c, turn):
    """a random nudge of the corners, a quarter turn now and then"""
    a = C0 * PAD / (1 + 2 * PAD); b = C0 - a
    q = np.float32([[a, a], [b, a], [b, b], [a, b]])
    q += np.random.normal(0, .028, (4, 2)) * (b - a) + np.random.normal(0, .02, 2) * (b - a)
    q = (q - q.mean(0)) * random.uniform(.94, 1.08) + q.mean(0)
    if random.random() < .45: k = random.randrange(1, 4); q = np.roll(q, k, 0); turn = (turn + k) % 4
    m = S * MARGIN / (1 + 2 * MARGIN)
    return cv2.warpPerspective(c, cv2.getPerspectiveTransform(np.float32(q), np.float32([[m, m], [S - m, m], [S - m, S - m], [m, S - m]])), (S, S), borderMode=cv2.BORDER_REPLICATE), turn


def job(a):
    """-> images, class, turn, mode: 0 all known, 1 up/down unknown, 2 turn unknown, +4 plain or red unknown"""
    seed, n_real, n_syn = a
    random.seed(seed); np.random.seed(seed % 2 ** 31); X, Y = [], []
    for i in np.random.choice(len(RX), n_real, p=RP):
        c, t, conf, r = RY[i]; im = RX[i]; mode = 0
        if conf < 75: mode = 1 if c in SYM180 else 2
        if c in RED:
            if r > 93: c = RED[c]
            elif r < 0 or r > (70 if c == 4 else 50): mode += 4
            elif random.random() < .3: im = redden(im); c = RED[c]
        im, t = warp_aug(im, t); X.append(photometric(im, .9, gray=.05)); Y.append((c, t, mode))
    while n_syn > 0:
        im, Q, C, K = scenes.scene(UB, 448, 640)
        for i in random.sample(range(len(Q)), min(len(Q), 10)):
            if (Q[i].min() < 0) or Q[i][:, 0].max() > 639 or Q[i][:, 1].max() > 447 or n_syn <= 0: continue
            c, t = warp_aug(cut(im, Q[i], C0, PAD), K[i]); X.append(c); Y.append((C[i], t, 2 if C[i] == BACK else 0)); n_syn -= 1
        q = np.float32([[0, 0], [1, 0], [1, 1.3], [0, 1.3]]) * random.uniform(20, 60) + [random.uniform(0, 560), random.uniform(0, 370)]  # not a tile
        if all(np.linalg.norm(q.mean(0) - a.mean(0)) > np.linalg.norm(a[0] - a[2]) * .75 for a in Q): X.append(cut(im, q, S, MARGIN)); Y.append((OTHER, 0, 2))
    for _ in range(12 if scenes.MATS and n_real else 0):  # the print on a mat isn't a tile either
        q = scenes.canon(np.float32([[-.5, -.67], [.5, -.67], [.5, .67], [-.5, .67]]) * random.uniform(25, 90) @ cv2.getRotationMatrix2D((0, 0), random.uniform(0, 360), 1)[:, :2].astype(np.float32)) + 80
        X.append(photometric(cut(scenes.mat(160, 160), q, S, MARGIN), .9, gray=.05)); Y.append((OTHER, 0, 2))
    return np.stack(X), np.array(Y)


def loss_fn(o, y):
    c, t, m = y.T; lc, lt = F.log_softmax(o[:, :NC], 1), F.log_softmax(o[:, NC:], 1); n = torch.arange(len(c))
    red = torch.zeros(NC, dtype=torch.long) - 1
    for a, b in RED.items(): red[a] = b
    pc = torch.where(m >= 4, torch.logaddexp(lc[n, c], lc[n, red[c].clamp(0)]), lc[n, c]); mt = m % 4
    pt = torch.where(mt == 1, torch.logaddexp(lt[n, t], lt[n, (t + 2) % 4]), lt[n, t]) * (mt < 2)
    return -(.95 * pc + .05 * lc.mean(1)).mean() - .5 * pt.mean()


def evaluate(net, X, Y):
    net.eval(); P = []
    with torch.no_grad():
        for i in range(0, len(X), 512): P.append(net(tt(X[i:i + 512])).numpy())
    net.train(); P = np.concatenate(P); c = P[:, :NC].argmax(1); t = P[:, NC:].argmax(1); y = Y[:, 0]
    known = Y[:, 2] < 4; tk = Y[:, 2] % 4 == 0; ax = np.isin(y, list(SYM180))
    return (c == y)[known].mean(), ((t == Y[:, 1]) | (ax & (t % 2 == Y[:, 1] % 2)))[tk].mean(), c


if __name__ == '__main__':
    ITERS = int(os.environ.get('ITERS', 14000)); torch.set_num_threads(int(os.environ.get('THREADS', 24))); LR = float(os.environ.get('LR', 3e-3))
    cache = f'{WORK}/faces.npz'
    RD = pickle.load(open(f'{WORK}/red.pkl', 'rb'))
    if not os.path.exists(cache):
        P = pickle.load(open(f'{WORK}/oriented.pkl', 'rb')); t = time.time(); D = {}
        with ProcessPoolExecutor(40, initializer=init) as ex:
            for part in ('train', 'valid', 'test'):
                R = [r for r in ex.map(photo_job, [p for p in P if f'/{part}/' in p['file']], chunksize=8) if r]
                D['X' + part] = np.concatenate([r[0] for r in R]); D['Y' + part] = np.concatenate([r[1] for r in R]).astype(int)
                print(part, len(D['X' + part]), 'faces of', sum(len(p['cls']) for p in P if f'/{part}/' in p['file']), round(time.time() - t), 's', flush=True)
        np.savez(cache, **D)
    D = np.load(cache); RX, RY = D['Xtrain'], D['Ytrain'].astype(int)
    for extra in [f for f in os.environ.get('EXTRA', '').split(',') if f]:  # hand-checked faces, counted several times over
        E = np.load(extra); RX = np.concatenate([RX] + [E['X']] * 6); RY = np.concatenate([RY] + [E['Y'].astype(int)] * 6)
    key = np.where(RY[:, 3] > 93, RY[:, 0] + 50, RY[:, 0]); n = np.bincount(key, minlength=100); RP = 1 / np.maximum(n, 400)[key]; RP[RY[:, 0] == OTHER] *= 2; RP /= RP.sum()
    UB = scenes.by_class(load_upright() + pickle.load(open(f'{WORK}/sprites.pkl', 'rb')))
    m = C0 * (PAD - MARGIN) / (1 + 2 * PAD); mid = lambda X: np.stack([cv2.resize(x[int(m):C0 - int(m), int(m):C0 - int(m)], (S, S), interpolation=cv2.INTER_AREA) for x in X])
    vX, vy = mid(D['Xtest']), D['Ytest'].astype(int)
    vY = np.stack([np.where(vy[:, 3] > 93, [RED.get(c, 0) for c in vy[:, 0]], vy[:, 0]), vy[:, 1], np.where(vy[:, 2] < 75, 2, 0) + 4 * (np.isin(vy[:, 0], list(RED)) & (vy[:, 3] <= 93) & ((vy[:, 3] < 0) | (vy[:, 3] > 50)))], 1)
    net = Reader(); print(sum(p.numel() for p in net.parameters()), 'weights', flush=True)
    if len(sys.argv) > 1: net.load_state_dict(torch.load(sys.argv[1]))
    ema = {k: v.clone() for k, v in net.state_dict().items()}
    opt = torch.optim.AdamW(net.parameters(), LR, weight_decay=.03); sch = torch.optim.lr_scheduler.OneCycleLR(opt, LR, total_steps=ITERS, pct_start=.1)
    with ProcessPoolExecutor(int(os.environ.get('JOBS', 26))) as ex:
        SY = job((10 ** 6, 0, 1500)); t = time.time(); pend = [ex.submit(job, (j, 176, 80)) for j in range(80)]; j = 80; A = 0
        for k in range(1, ITERS + 1):
            x, y = pend.pop(0).result(); pend.append(ex.submit(job, (j, 176, 80))); j += 1
            l = loss_fn(net(tt(x)), torch.from_numpy(y)); opt.zero_grad(); l.backward(); nn.utils.clip_grad_norm_(net.parameters(), 5); opt.step(); sch.step(); A = A * .98 + l.item() * .02
            for n, v in net.state_dict().items(): ema[n] = ema[n].lerp(v, .003) if v.is_floating_point() and k > 500 else v.clone()
            if k % 1000 == 0 or k == ITERS:
                e = Reader(); e.load_state_dict(ema); torch.save(ema, f'{WORK}/reader.pt')
                a, b, c = evaluate(e, vX, vY); a2, b2, _ = evaluate(e, *SY)
                print(k, f'loss {A:.3f} | real: tile {a:.4f} turn {b:.4f} | made-up: tile {a2:.4f} turn {b2:.4f}', round(time.time() - t), 's', flush=True)
    bad = np.where((c != vY[:, 0]) & (vY[:, 2] < 4))[0]; print(len(bad), 'misread of', len(vY))
    s = [cv2.putText(vX[i].copy(), f'{NAMES[vY[i, 0]]}>{NAMES[c[i]]}', (1, 62), 0, .36, (0, 0, 255), 1) for i in bad[:200]]
    while len(s) % 20: s.append(np.zeros((S, S, 3), np.uint8))
    if s: cv2.imwrite(f'{WORK}/misread.jpg', np.vstack([np.hstack(s[i:i + 20]) for i in range(0, len(s), 20)]))
