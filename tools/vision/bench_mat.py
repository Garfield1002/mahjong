"""
Printed mats for bench-mat.ts: bare pieces of one ($MJ_DATA/mats), then made-up
hands lying on it. Usage: bench_mat.py top.png (a photo of the mat, no tiles on it)
"""
import json, os, pickle, random, struct, sys
import cv2, numpy as np
from common import *
import scenes

if __name__ == '__main__':
    random.seed(11); np.random.seed(11)
    out = f'{WORK}/mat'; os.makedirs(out, exist_ok=True)
    mats = [cv2.imread(f'{DATA}/mats/{f}') for f in sys.argv[1:]]
    ub = scenes.by_class(load_upright() + pickle.load(open(f'{WORK}/sprites.pkl', 'rb')))
    H, W = 480, 832; truth = {}
    scenes.MATS = mats; scenes.MAT_SHARE = 1
    for i in range(160):
        if i < 60: im, Q, C = photometric(scenes.background(H, W), .6), [], []
        else: im, Q, C, _ = scenes.scene(ub, H, W)
        a = np.dstack([im[..., ::-1], np.full((H, W), 255, np.uint8)])
        open(f'{out}/{i}.rgba', 'wb').write(struct.pack('<II', W, H) + a.tobytes())
        truth[i] = [[*map(float, np.mean(q, 0)), float(np.linalg.norm(q[1] - q[0])), int(c)] for q, c in zip(Q, C)]
        if i in (0, 1, 2, 60, 61, 62, 63, 64, 65): cv2.imwrite(f'{out}/{i}.jpg', im)
    json.dump(truth, open(f'{out}/truth.json', 'w'))
