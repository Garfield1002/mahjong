"""
Step 4. Both nets -> client/src/lib/scan/tiles.bin, for client/src/lib/scan/net.ts:
u32 header length, JSON header, weights. Batch norms are folded in, weights
are 8-bit with one scale per output channel. Also writes a small fixture (net
inputs and PyTorch's own outputs) that the browser code is tested against.
"""
import json, os, struct, sys
import cv2, numpy as np, torch, torch.nn as nn
from common import *
from detector import Detector, DS, tt
from reader import Reader

blob = bytearray()


def put(a):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob.extend(a.tobytes()); return o


def weights(w, b, dw=False):
    """w: (rows, out) -> 8-bit, scales, biases, padded to 8 outputs"""
    out = w.shape[1]; pad = -out % 8
    w = np.pad(w, ((0, 0), (0, pad))); b = np.pad(b, (0, pad)); s = np.maximum(np.abs(w).max(0), 1e-8) / 127
    q = np.round(w / s).astype(np.int8)
    if not dw: q = q.reshape(len(w), -1, 8).transpose(1, 0, 2)  # blocks of 8 outputs
    return [put(q), put(s.astype(np.float32)), put(b.astype(np.float32))]


class Emit:
    def __init__(s): s.ops, s.n = [], 1
    def new(s): s.n += 1; return s.n - 1
    def conv(s, seq, x):
        c, bn = seq[0], seq[1]; g = (bn.weight / (bn.running_var + bn.eps).sqrt()).detach().numpy()
        w = c.weight.detach().numpy() * g[:, None, None, None]; b = (bn.bias - bn.running_mean * torch.from_numpy(g)).detach().numpy(); y = s.new(); i, o, k = w.shape[1], w.shape[0], w.shape[2]
        if c.groups > 1: s.ops.append(['dw', x, y, o, o, c.stride[0], *weights(w[:, 0].reshape(o, 9).T, b, True)])
        elif k == 3: s.ops.append(['c3', x, y, i, o, c.stride[0], *weights(w.transpose(2, 3, 1, 0).reshape(9 * i, o), b)])
        else: s.ops.append(['c1', x, y, i, o, 1, *weights(w.reshape(o, i).T, b)])
        return y
    def linear(s, w, b, x, kind='out'):
        y = s.new(); s.ops.append([kind, x, y, w.shape[1], w.shape[0], 1, *weights(w.T, b)]); return y
    def add(s, a, b): y = s.new(); s.ops.append(['add', a, y, b]); return y
    def up(s, a): y = s.new(); s.ops.append(['up', a, y]); return y
    def go(s, m, x):
        if isinstance(m, DS): y = s.conv(m.pw, s.conv(m.dw, x)); return s.add(x, y) if m.skip else y
        if isinstance(m, nn.Sequential) and isinstance(m[0], nn.Conv2d): return s.conv(m, x)
        for k in m: x = s.go(k, x)
        return x


def main():
    d = Detector(); d.load_state_dict(torch.load(f'{WORK}/detector.pt')); d.eval()
    r = Reader(); r.load_state_dict(torch.load(f'{WORK}/reader.pt')); r.eval()
    e = Emit(); a = e.go(d.a, 0); b = e.go(d.b, a); c = e.go(d.c, b)
    b = e.go(d.ub, e.add(e.go(d.lb, b), e.up(c))); u = e.go(d.ua, e.add(e.go(d.la, a), e.up(b)))
    e.linear(d.out.weight.detach().numpy()[:, :, 0, 0], d.out.bias.detach().numpy(), u)
    f = Emit(); x = f.go(r.f, 0); w = r.out.weight.detach().numpy()
    w = w.reshape(len(w), -1, 4, 4).transpose(0, 2, 3, 1).reshape(len(w), -1)  # channels first -> channels last
    f.linear(w, r.out.bias.detach().numpy(), x, 'all')
    head = json.dumps(dict(classes=NAMES, find=e.ops, read=f.ops)).encode()
    while (len(head) + 4) % 4: head += b' '
    root = os.path.join(HERE, '../../client/')
    if len(sys.argv) > 1: open(sys.argv[1], 'wb').write(struct.pack('<I', len(head)) + head + blob); return  # only to try it
    open(root + 'src/lib/scan/tiles.bin', 'wb').write(struct.pack('<I', len(head)) + head + blob)
    print('tiles.bin', (len(head) + len(blob)) // 1024, 'KB')
    # fixture: a noisy picture (real photos aren't ours to put in the repo)
    rng = np.random.default_rng(0); im = cv2.resize(rng.integers(0, 255, (12, 20, 3), np.uint8), (160, 96), interpolation=cv2.INTER_CUBIC); f64 = im[:64, :64]
    with torch.no_grad(): o = d(tt(im[None]))[0].permute(1, 2, 0).numpy(); q = r(tt(f64[None]))[0].numpy()
    json.dump(dict(w=160, h=96, bgr=im.reshape(-1).tolist(), find=np.round(o, 3).reshape(-1).tolist(), read=np.round(q, 3).tolist()), open(root + 'src/lib/scan/net.fixture.json', 'w'), separators=(',', ':'))


if __name__ == '__main__': main()
