"""
Step 1. The photos say which tile is where but not which way up it is, and a
third of them were mirrored when the set was exported. Learn "which way up" on
tiles known to be upright, then read it off the photos: the kind is known, a
photo is mirrored as a whole, and agreement is refined over a few rounds.
Writes work/oriented.pkl: every photo with its mirror flag and tile turns.
"""
import pickle, random, sys, time
import numpy as np, cv2, torch, torch.nn as nn, torch.nn.functional as F
from concurrent.futures import ProcessPoolExecutor
from common import *

S = 48


def crop_job(p):
    im = cv2.imread(p['file'])
    out = []
    for x, y, w, h in p['boxes']:
        m = .04 * max(w, h)
        H, W = im.shape[:2]
        c = im[int(np.clip(y - m, 0, H - 2)):int(np.clip(y + h + m, 1, H - 1)) + 1, int(np.clip(x - m, 0, W - 2)):int(np.clip(x + w + m, 1, W - 1)) + 1]
        out.append(cv2.resize(c, (S, S), interpolation=cv2.INTER_AREA) if c.size else np.zeros((S, S, 3), np.uint8))
    return np.stack(out)


def synth(args):
    """n upright tiles, tilted, boxed as the labels are; turn 0-3 (clockwise quarter turns), mirror 0/1"""
    seed, n = args
    random.seed(seed); np.random.seed(seed)
    X, Y = [], []
    for _ in range(n):
        im, c = random.choice(UP)
        t = random.randrange(4)
        im = np.rot90(im, -t)
        h, w = im.shape[:2]
        W = 320
        M = cv2.getRotationMatrix2D((w / 2, h / 2), random.gauss(0, 11), random.uniform(.9, 1.1))
        M[:, 2] += [W / 2 - w / 2, W / 2 - h / 2]
        P = np.vstack([M, [0, 0, 1]])
        sh = np.array([[random.uniform(.65, 1.15), random.gauss(0, .12), 0], [random.gauss(0, .12), random.uniform(.65, 1.1), 0], [0, 0, 1]])
        C = np.array([[1, 0, -W / 2], [0, 1, -W / 2], [0, 0, 1]]); D = np.array([[1, 0, W / 2], [0, 1, W / 2], [0, 0, 1]])
        P = D @ sh @ C @ P
        bg = np.full((W, W, 3), 0, np.uint8); bg[:] = [random.randint(0, 255) for _ in range(3)] if random.random() < .4 else [random.randint(190, 245)] * 3
        q = cv2.perspectiveTransform(np.float32([[[0, 0], [w, 0], [w, h], [0, h]]]), P)[0]
        a = cv2.warpPerspective(im, P, (W, W), dst=bg, borderMode=cv2.BORDER_TRANSPARENT, flags=cv2.INTER_AREA)
        x0, y0 = q.min(0); x1, y1 = q.max(0)
        g = [random.gauss(.02, .05) for _ in range(4)]
        x0 -= g[0] * (x1 - x0); x1 += g[1] * (x1 - x0); y0 -= g[2] * (y1 - y0); y1 += g[3] * (y1 - y0)
        x0, y0 = max(0, int(x0)), max(0, int(y0))
        a = cv2.resize(a[y0:int(y1) + 1, x0:int(x1) + 1], (S, S), interpolation=cv2.INTER_AREA)
        m = random.random() < .5
        if m: a = a[:, ::-1]; t = -t % 4
        X.append(photometric(a, gray=.15)); Y.append((c, t, int(m)))
    return np.stack(X), np.array(Y)


class Net(nn.Module):
    def __init__(s, w=40):
        super().__init__()
        def b(i, o, st): return nn.Sequential(nn.Conv2d(i, o, 3, st, 1, bias=False), nn.BatchNorm2d(o), nn.ReLU())
        s.f = nn.Sequential(b(3, w, 2), b(w, w, 1), b(w, 2 * w, 2), b(2 * w, 2 * w, 1), b(2 * w, 4 * w, 2), b(4 * w, 4 * w, 1), nn.Flatten(), nn.Dropout(.2), nn.Linear(4 * w * 36, NC * 8))
    def forward(s, x): return s.f(x)  # class x mirror x turn


def tt(a): return torch.from_numpy(a).permute(0, 3, 1, 2).float().div_(127.5).sub_(1)


def aug_real(a, y):
    """turn/mirror a batch of real crops, keeping the labels true"""
    a = a.copy(); y = y.copy()
    for i in range(len(a)):
        k = random.randrange(4); a[i] = np.rot90(a[i], -k); y[i, 1] = (y[i, 1] + k) % 4
        if random.random() < .5: a[i] = a[i][:, ::-1].copy(); y[i, 1] = -y[i, 1] % 4; y[i, 2] ^= 1
    f = a.astype(np.float32); n = len(f)
    f = (f - 128) * np.random.uniform(.6, 1.25, (n, 1, 1, 1)) + 128 + np.random.uniform(-40, 25, (n, 1, 1, 1))
    f *= np.random.uniform(.85, 1.12, (n, 1, 1, 3))
    return np.clip(f, 0, 255).astype(np.uint8), y


def logp_given_kind(net, X, C):
    out = []
    net.eval()
    with torch.no_grad():
        for i in range(0, len(X), 1024):
            l = net(tt(X[i:i + 1024])).view(-1, NC, 8)
            out.append(F.log_softmax(l[torch.arange(len(l)), torch.from_numpy(C[i:i + 1024])], 1).numpy())
    return np.concatenate(out).reshape(-1, 2, 4)


if __name__ == '__main__':
    torch.set_num_threads(24)
    UP = load_upright()
    print(len(UP), 'upright tiles')
    photos = sum((load_photos(s) for s in ('train', 'valid', 'test')), [])
    with ProcessPoolExecutor(32) as ex:
        t = time.time()
        crops = list(ex.map(crop_job, photos, chunksize=16))
        X = np.concatenate(crops); C = np.concatenate([p['cls'] for p in photos]); img = np.repeat(np.arange(len(photos)), [len(c) for c in crops])
        print(len(X), 'real crops', time.time() - t, flush=True)
        net = Net(); lab = None
        for rnd in range(4):
            it = 900 if rnd == 0 else 1200
            opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=.02); sch = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, total_steps=it)
            net.train(); t = time.time()
            for k, (sx, sy) in enumerate(ex.map(synth, [(rnd * 100000 + j, 192) for j in range(it)], chunksize=4)):
                if lab is not None:
                    i = np.random.choice(good, 320); rx, ry = aug_real(X[i], lab[i]); sx = np.concatenate([sx, rx]); sy = np.concatenate([sy, ry])
                y = torch.from_numpy(sy[:, 0] * 8 + sy[:, 2] * 4 + sy[:, 1])
                loss = F.cross_entropy(net(tt(sx)), y, label_smoothing=.05)
                opt.zero_grad(); loss.backward(); opt.step(); sch.step()
                if k % 300 == 0: print(rnd, k, round(loss.item(), 3), round(time.time() - t), flush=True)
            L = logp_given_kind(net, X, C)
            # an upside-down-symmetric face says nothing about up/down; most faces do. One mirror flag per photo.
            per = np.zeros((len(photos), 2)); np.add.at(per, img, np.logaddexp.reduce(L, 2).clip(-6))
            mir = per.argmax(1); margin = np.abs(per[:, 0] - per[:, 1])
            Lm = L[np.arange(len(L)), mir[img]]; turn = Lm.argmax(1)
            conf = np.exp(Lm.max(1) - np.logaddexp.reduce(Lm, 1))
            good = np.where((margin[img] > 2) & (conf > .8) & (C != OTHER))[0]
            lab = np.stack([C, turn, mir[img]], 1)
            own = L.reshape(len(L), 8).argmax(1) // 4
            print(f'round {rnd}: mirrored {mir.mean():.3f}, confident {len(good) / len(X):.3f}, own mirror agrees with photo {(own == mir[img]).mean():.3f}, turns', np.bincount(turn, minlength=4), flush=True)
    k = 0
    for j, p in enumerate(photos):
        n = len(p['boxes']); p['mirror'] = int(mir[j]); p['margin'] = float(margin[j]); p['turn'] = turn[k:k + n].tolist(); p['conf'] = conf[k:k + n].tolist(); k += n
    pickle.dump(photos, open(f'{WORK}/oriented.pkl', 'wb'))
    np.savez(f'{WORK}/crops48.npz', X=X, lab=lab, img=img, conf=conf)
