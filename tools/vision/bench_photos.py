"""The bench photos as plain pixels for bench.ts (no more than 3600 px a side, as the app keeps them)."""
import os, re, struct, sys
import cv2, numpy as np
from PIL import Image
from common import *

os.makedirs(f'{WORK}/bench', exist_ok=True)
for l in open(f'{HERE}/bench.txt'):
    m = re.match(r'(\d+)', l)
    if not m: continue
    im = np.array(Image.open(f'{DATA}/kaggle_mobile/x/{int(m[1]):06d}.png').convert('RGB'))
    k = min(1, 3600 / max(im.shape[:2]))
    if k < 1: im = cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    a = np.dstack([im, np.full(im.shape[:2], 255, np.uint8)])
    open(f'{WORK}/bench/{m[1]}.rgba', 'wb').write(struct.pack('<II', a.shape[1], a.shape[0]) + a.tobytes())
