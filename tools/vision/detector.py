"""
Step 2. The finder: a small fully convolutional net that marks the middle of
every tile face and gives its four corners. Made-up scenes teach it corners;
real photos (boxes only) teach it what tables look like: a face's corners must
span its box, and only the surroundings of labelled tiles count as "no tile",
since the photos leave other tiles unlabelled.
"""
import os, pickle, random, sys, time
import cv2, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from concurrent.futures import ProcessPoolExecutor
from common import *
import scenes

H, W, ST = 320, 448, 8


def conv(i, o, k=3, s=1, g=1):
    return nn.Sequential(nn.Conv2d(i, o, k, s, k // 2, groups=g, bias=False), nn.BatchNorm2d(o), nn.ReLU())


class DS(nn.Module):
    """depthwise 3x3 then 1x1; a skip when shapes allow"""
    def __init__(s, i, o, st=1):
        super().__init__()
        s.dw = conv(i, i, 3, st, i); s.pw = conv(i, o, 1); s.skip = i == o and st == 1
    def forward(s, x):
        y = s.pw(s.dw(x))
        return x + y if s.skip else y


class Detector(nn.Module):
    def __init__(s):
        super().__init__()
        s.a = nn.Sequential(conv(3, 16, 3, 2), DS(16, 32, 2), DS(32, 32), DS(32, 64, 2), DS(64, 64), DS(64, 64))
        s.b = nn.Sequential(DS(64, 128, 2), DS(128, 128), DS(128, 128), DS(128, 128))
        s.c = nn.Sequential(DS(128, 192, 2), DS(192, 192), DS(192, 192), conv(192, 96, 1))
        s.lb, s.la = conv(128, 96, 1), conv(64, 64, 1)
        s.ub = nn.Sequential(DS(96, 96), conv(96, 64, 1))
        s.ua = nn.Sequential(DS(64, 64), DS(64, 64))
        s.out = nn.Conv2d(64, 9, 1)
        s.out.weight.data.mul_(.1); s.out.bias.data.zero_(); s.out.bias.data[0] = -4
    def forward(s, x):
        a = s.a(x); b = s.b(a); c = s.c(b)
        up = lambda t: F.interpolate(t, scale_factor=2, mode='nearest')
        b = s.ub(s.lb(b) + up(c))
        return s.out(s.ua(s.la(a) + up(b)))


def real(photos):
    p = random.choice(photos)
    im = cv2.imread(p['file'])
    B = np.float32(p['boxes']); B[:, 2:] += B[:, :2]
    side = np.median(np.minimum(B[:, 2] - B[:, 0], B[:, 3] - B[:, 1]))
    s = np.exp(random.uniform(np.log(20), np.log(75))) / side
    c = random.choice(B); cx, cy = (c[0] + c[2]) / 2 * s, (c[1] + c[3]) / 2 * s
    if s < 1: im = cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    else: im = cv2.resize(im, None, fx=s, fy=s)
    t = [random.uniform(.15, .85) * W - cx, random.uniform(.2, .8) * H - cy]
    im = cv2.warpAffine(im, np.float32([[1, 0, t[0]], [0, 1, t[1]]]), (W, H), borderValue=[random.randint(0, 255)] * 3)
    B = B * s + [t[0], t[1], t[0], t[1]]
    if random.random() < .5: im = im[:, ::-1]; B = np.c_[W - B[:, 2], B[:, 1], W - B[:, 0], B[:, 3]]
    if random.random() < .1: im = im[::-1, ::-1]; B = np.c_[W - B[:, 2], H - B[:, 3], W - B[:, 0], H - B[:, 1]]
    return photometric(np.ascontiguousarray(im), .7, gray=.04), B


def target(Q, boxes):
    """heat, corner targets, weights. Channel plan: heat | 8 corner offsets/8 | w_heat | w_corner | extents flag"""
    h, w = H // ST, W // ST
    heat = np.zeros((h, w), np.float32); T = np.zeros((8, h, w), np.float32); wt = np.zeros((h, w), np.float32); best = np.full((h, w), 1e9, np.float32)
    gy, gx = np.mgrid[:h, :w]; px, py = gx * ST + ST / 2, gy * ST + ST / 2
    for q in Q:
        c = q.mean(0); sz = max(6., (np.linalg.norm(q[1] - q[0]) + np.linalg.norm(q[2] - q[1])) / 2)
        d2 = (px - c[0]) ** 2 + (py - c[1]) ** 2
        heat = np.maximum(heat, np.exp(-d2 / (2 * (sz * .14 + 1.5) ** 2)))
        iy, ix = int(c[1] // ST), int(c[0] // ST)
        if 0 <= iy < h and 0 <= ix < w: heat[iy, ix] = 1
        near = (d2 < (sz * .3 + 3) ** 2) & (d2 < best)
        best[near] = d2[near]; wt[near] = 8 / sz
        off = (q.reshape(8)[:, None, None] - np.stack([px, py] * 4)) / ST
        T[:, near] = off[:, near]
    wh = np.ones((h, w), np.float32)
    if boxes:
        m = np.zeros((h, w), bool)
        for q in Q:
            x0, y0 = q.min(0); x1, y1 = q.max(0); g = .55 * min(x1 - x0, y1 - y0)
            m |= (px > x0 - g) & (px < x1 + g) & (py > y0 - g) & (py < y1 + g)
        wh = m.astype(np.float32)
    return np.concatenate([heat[None], T, wh[None], wt[None], np.full((1, h, w), float(boxes), np.float32)])


def job(a):
    seed, ns, nr = a
    random.seed(seed); np.random.seed(seed % 2 ** 31)
    X, Y = [], []
    for _ in range(ns):
        im, Q, _, _ = scenes.scene(UB, H, W); X.append(im); Y.append(target(Q, False))
    for _ in range(nr):
        im, B = real(PH); X.append(im); Y.append(target(np.stack([B[:, [0, 1]], B[:, [2, 1]], B[:, [2, 3]], B[:, [0, 3]]], 1), True))
    return np.stack(X), np.stack(Y)


def loss_fn(o, y):
    heat, T, wh, wt, bx = y[:, 0], y[:, 1:9], y[:, 9], y[:, 10], y[:, 11]
    p = torch.sigmoid(o[:, 0].float()).clamp(1e-4, 1 - 1e-4)
    pos = (heat == 1).float()
    fl = -(pos * (1 - p) ** 2 * p.log() + (1 - pos) * (1 - heat) ** 4 * p ** 2 * (1 - p).log()) * wh
    q = o[:, 1:9]
    d = F.smooth_l1_loss(q, T, reduction='none', beta=.1).mean(1)
    ext = lambda a: torch.stack([a[:, 0::2].amin(1), a[:, 1::2].amin(1), a[:, 0::2].amax(1), a[:, 1::2].amax(1)], 1)
    e = F.smooth_l1_loss(ext(q), ext(T), reduction='none', beta=.1).mean(1)
    # a face is close to a parallelogram: keeps real photos' corners honest
    par = F.smooth_l1_loss(q[:, 0:2] + q[:, 4:6], q[:, 2:4] + q[:, 6:8], reduction='none', beta=.1).mean(1)
    l = torch.where(bx > 0, .5 * e + .2 * par, d) * wt
    return fl.sum() / pos.sum().clamp(1), l.sum() / wt.gt(0).sum().clamp(1) * 4


def decode(o, thr=.35):
    """net output (9,h,w) -> [(score, quad)] in input pixels"""
    p = 1 / (1 + np.exp(-o[0])); h, w = p.shape
    mx = cv2.dilate(p, np.ones((3, 3), np.uint8))
    ys, xs = np.where((p >= mx) & (p > thr)); r = []
    for i in np.argsort(-p[ys, xs]):
        y, x = ys[i], xs[i]
        q = o[1:9, y, x].reshape(4, 2) * ST + [x * ST + ST / 2, y * ST + ST / 2]
        c = q.mean(0); m = min(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[1]))
        if all(np.linalg.norm(c - b.mean(0)) > .5 * min(m, np.linalg.norm(b[1] - b[0]), np.linalg.norm(b[2] - b[1])) for _, b in r): r.append((float(p[y, x]), q))
    return r


def tt(a): return torch.from_numpy(np.ascontiguousarray(a)).permute(0, 3, 1, 2).float().div_(127.5).sub_(1)


def score(net, X, Y):
    """recall / precision at a fair match, corner error in tile widths (made-up scenes)"""
    tp = fn = fp = 0; err = []
    net.eval()
    with torch.no_grad(): O = net(tt(X)).numpy()
    for o, y in zip(O, Y):
        g = [(y[1:9, a, b].reshape(4, 2) * ST + [b * ST + ST / 2, a * ST + ST / 2]) for a, b in zip(*np.where(y[0] == 1)) if y[10, a, b] > 0]
        d = decode(o); used = set()
        for q in g:
            sz = np.linalg.norm(q[1] - q[0]); k = [(np.linalg.norm(b.mean(0) - q.mean(0)), i) for i, (_, b) in enumerate(d) if i not in used]
            if k and min(k)[0] < .4 * sz: used.add(min(k)[1]); tp += 1; err.append(np.linalg.norm(d[min(k)[1]][1] - q, axis=1).mean() / sz)
            else: fn += 1
        if y[11].max() == 0: fp += len(d) - len(used)
    net.train()
    return f'recall {tp / max(1, tp + fn):.3f} false {fp} of {tp + fp} corner err {np.mean(err or [9]):.3f}'


if __name__ == '__main__':
    ITERS = int(os.environ.get('ITERS', 9000)); B = 24
    torch.set_num_threads(int(os.environ.get('THREADS', 28))); LR = float(os.environ.get('LR', 3e-3))
    UB = scenes.by_class(load_upright() + (pickle.load(open(f'{WORK}/sprites.pkl', 'rb')) if os.path.exists(f'{WORK}/sprites.pkl') else []))
    PH = load_photos('train')
    ck = f'{WORK}/detector.pt'
    net = Detector()
    if len(sys.argv) > 1: net.load_state_dict(torch.load(sys.argv[1]))
    print(sum(p.numel() for p in net.parameters()), 'weights', flush=True)
    ema = {k: v.clone() for k, v in net.state_dict().items()}
    opt = torch.optim.AdamW(net.parameters(), LR, weight_decay=.02); sch = torch.optim.lr_scheduler.OneCycleLR(opt, LR, total_steps=ITERS, pct_start=.08)
    with ProcessPoolExecutor(int(os.environ.get('JOBS', 22))) as ex:
        vx, vy = job((10 ** 6, 96, 0))
        train = PH; PH = load_photos('valid'); rx, ry = job((10 ** 6 + 1, 0, 96)); PH = train
        t = time.time(); it = iter([]); k = 0; A = [0, 0]
        pend = [ex.submit(job, (j, 14, 10)) for j in range(60)]; j = 60
        while k < ITERS:
            x, y = pend.pop(0).result(); pend.append(ex.submit(job, (j, 14, 10))); j += 1
            a, b = loss_fn(net(tt(x)), torch.from_numpy(y)); opt.zero_grad(); (a + b).backward()
            nn.utils.clip_grad_norm_(net.parameters(), 5); opt.step(); sch.step(); k += 1
            for n, v in net.state_dict().items(): ema[n] = ema[n].lerp(v, min(.004, 1)) if v.is_floating_point() and k > 500 else v.clone()
            A = [A[0] * .98 + a.item() * .02, A[1] * .98 + b.item() * .02]
            if k % 50 == 0: print(k, f'{A[0]:.3f} {A[1]:.3f}', round(time.time() - t), 's', flush=True)
            if k % min(1000, max(1, ITERS // 4)) == 0 or k == ITERS:
                e = Detector(); e.load_state_dict(ema); torch.save(ema, ck)
                print('  made-up:', score(e, vx, vy), '| real:', score(e, rx, ry), flush=True)
