"""Made-up photos of whole hands with a kan, every way players lay one, for bench-kans.ts."""
import json, os, struct, sys
import scenes
from scenes import *

N = int(os.environ.get('N', 12))
WAYS = ['ends down', 'middle down', 'one down', 'all up', 'open', 'added']
os.makedirs(f'{WORK}/kans', exist_ok=True)
random.seed(11); np.random.seed(11)
ub = by_class(load_upright())
want = []
name = lambda c: '_' if c == BACK else NAMES[c]
for way in WAYS:
    for n in range(N):
        hand = []
        for _ in range(3): a = random.randrange(3) * 9 + random.randrange(7); hand += [a, a + 1, a + 2]
        hand += [random.randrange(27, 34)] * 2
        k = random.choice([c for c in range(34) if c not in hand and c != 31])
        T, row = [], []
        x = 0
        for c in hand: T.append((x + .5, 0, random.gauss(0, 1), c)); row.append(name(c)); x += 1.01
        x += random.uniform(.4, 1)
        cs = [k] * 4
        for i in {'ends down': [0, 3], 'middle down': [1, 2], 'one down': [3]}.get(way, []): cs[i] = BACK
        for i, c in enumerate(cs[:3] if way == 'added' else cs):
            if way in ('open', 'added') and i == 1:
                T.append((x + TH / 2, (TH - 1) / 2, 90, c)); row.append(name(c) + "'")
                if way == 'added': T.append((x + TH / 2, (TH - 1) / 2 - 1.01, 90, c)); row.append(name(c) + "'")
                x += TH + .01
            else: T.append((x + .5, 0, random.gauss(0, 1), c)); row.append(name(c)); x += 1.01
        # as the app frames it: from the player's side, the row across the picture
        scenes.layout = lambda: T
        while True:
            im, Q, C, _ = scene(ub, 480, 1500)
            size = np.median([np.linalg.norm(q[1] - q[0]) for q in Q]) if len(Q) else 0
            inside = all(q.min() > 4 and q[:, 0].max() < 1496 and q[:, 1].max() < 476 for q in Q)
            if len(Q) == len(T) and size > 40 and inside: break
        f = f'{len(want)}.rgba'
        a = np.dstack([im[..., ::-1], np.full(im.shape[:2], 255, np.uint8)])
        open(f'{WORK}/kans/{f}', 'wb').write(struct.pack('<II', a.shape[1], a.shape[0]) + a.tobytes())
        cv2.imwrite(f'{WORK}/kans/{len(want)}.jpg', im)
        want.append(dict(way=way, row=row))
json.dump(want, open(f'{WORK}/kans/want.json', 'w'))
