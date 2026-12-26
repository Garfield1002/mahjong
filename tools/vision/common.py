"""Shared pieces of the tile-reader training: classes, sources, augmentation."""
import csv, glob, json, os, random
import cv2
import numpy as np

cv2.setNumThreads(1)
HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.environ.get('MJ_DATA', os.path.expanduser('~/dev/mahjong-vision/data'))
WORK = os.environ.get('MJ_WORK', os.path.expanduser('~/dev/mahjong-vision/work'))
os.makedirs(WORK, exist_ok=True)

# 0..33 = the engine's kinds (man, pin, sou, E S W N haku hatsu chun),
# then the red fives, a tile's back, and "not a riichi tile" (flowers, seasons)
RED = {4: 34, 13: 35, 22: 36}
BACK, OTHER, NC = 37, 38, 39
NAMES = [f'{r}{s}' for s in 'mps' for r in range(1, 10)] + [f'{r}z' for r in range(1, 8)] + ['0m', '0p', '0s', 'back', 'other']

# faces that look the same upside down: up/down can't be read off them
SYM180 = {9, 10, 12, 13, 16, 17, 19, 21, 22, 23, 25, 26, 31, 35, 36, BACK}

_HON = {'EW': 27, 'SW': 28, 'WW': 29, 'NW': 30, 'WD': 31, 'GD': 32, 'RD': 33}


def roboflow_class(n):
    if n in _HON:
        return _HON[n]
    if n[1] in 'FS':
        return OTHER
    return {'C': 0, 'D': 9, 'B': 18}[n[1]] + int(n[0]) - 1


def load_photos(split):
    """The labelled photos: [{file, boxes [[x,y,w,h]], cls [..], base}]"""
    root = f'{DATA}/kaggle_cc0/x/{split}/'
    d = json.load(open(glob.glob(root + '*.json')[0]))
    names = {c['id']: c['name'] for c in d['categories']}
    by = {}
    for a in d['annotations']:
        by.setdefault(a['image_id'], []).append(a)
    out = []
    held = set()  # the splits share a few photos: those stay out of training
    if split == 'train':
        for s in ('valid', 'test'):
            held |= {os.path.basename(f).split('.rf.')[0] for f in glob.glob(f'{DATA}/kaggle_cc0/x/{s}/*.jpg')}
    for i in d['images']:
        an = by.get(i['id'], [])
        if an and i['file_name'].split('.rf.')[0] not in held:
            out.append(dict(file=root + i['file_name'], boxes=[a['bbox'] for a in an],
                            cls=[roboflow_class(names[a['category_id']]) for a in an],
                            base=i['file_name'].split('.rf.')[0]))
    return out


def load_upright():
    """Tiles known to be upright: scanned faces (Camerash) and our own CC0 art. [(img, cls)]"""
    out = []
    root = f'{DATA}/mahjong-dataset/'
    for r in csv.DictReader(open(root + 'tiles-data/data.csv')):
        if not r['label']:
            continue
        l = int(r['label'])
        c = 8 + l if l <= 9 else 8 + l if l <= 18 else l - 19 if l <= 27 else {28: 27, 29: 28, 30: 29, 31: 30, 32: 33, 33: 32, 34: 31}.get(l, OTHER)
        im = cv2.imread(root + 'tiles-resized/' + r['image-name'])
        if im is not None:
            out.append((cv2.resize(im, (120, 160), interpolation=cv2.INTER_AREA), c))
    art = os.path.join(HERE, '../../client/public/tiles/')
    for c in range(38):
        if c < 27:
            n = 'mps'[c // 9] + str(c % 9 + 1)
        elif c < 34:
            n = f'z{c - 26}'
        else:
            n = ['m5r', 'p5r', 's5r', 'back'][c - 34]
        im = cv2.imread(art + n + '.png', cv2.IMREAD_UNCHANGED)
        a = im[..., 3:] / 255.0 if im.shape[2] == 4 else 1.0
        im = (im[..., :3] * a + 235 * (1 - a)).astype(np.uint8)
        im = cv2.resize(im, (120, 160), interpolation=cv2.INTER_AREA)
        out += [(im, c)] * 4
        if c == 31:  # a plain haku, as many riichi sets have it
            out += [(np.full((160, 120, 3), 238, np.uint8), c)] * 10
    return out


def redden(im):
    """Paint every inked part of a five red: a red five from a plain one."""
    lab = cv2.cvtColor(im, cv2.COLOR_BGR2HSV).astype(np.float32)
    base = np.percentile(lab[..., 2], 80)
    ink = np.clip(np.maximum((base - lab[..., 2]) / 90, (lab[..., 1] - 60) / 80), 0, 1)[..., None]
    red = np.array([random.uniform(20, 60), random.uniform(15, 50), random.uniform(150, 215)], np.float32)
    return (im * (1 - ink) + red * ink).astype(np.uint8)


def photometric(im, strong=1.0, gray=0.0):
    """Light, white balance, shadow, blur, noise, jpeg."""
    r = random
    f = im.astype(np.float32)
    if gray and r.random() < gray:
        f[:] = f.mean(2, keepdims=True)
    f *= np.array([r.uniform(1 - .18 * strong, 1 + .12 * strong) for _ in range(3)], np.float32)
    f = (f - 128) * r.uniform(1 - .4 * strong, 1 + .25 * strong) + 128 + r.uniform(-45, 25) * strong
    h, w = f.shape[:2]
    if r.random() < .5:  # a soft shadow or glare across it
        a = r.uniform(0, 6.28)
        g = (np.linspace(-1, 1, w)[None] * np.cos(a) + np.linspace(-1, 1, h)[:, None] * np.sin(a)) * r.uniform(1, 8) + r.uniform(-1, 1)
        f *= (1 + r.uniform(-.45, .3) * strong / (1 + np.exp(-g)))[..., None].astype(np.float32)
    f = np.clip(f, 0, 255)
    if r.random() < .35:
        f = cv2.GaussianBlur(f, (0, 0), r.uniform(.3, 1.3))
    if r.random() < .15:  # motion
        k = np.zeros((5, 5), np.float32)
        k[2] = .2
        f = cv2.filter2D(f, -1, k if r.random() < .5 else k.T)
    if r.random() < .5:
        f = f + np.random.randn(*f.shape).astype(np.float32) * r.uniform(1, 9)
    f = np.clip(f, 0, 255).astype(np.uint8)
    if r.random() < .3:
        f = cv2.imdecode(cv2.imencode('.jpg', f, [1, r.randint(30, 85)])[1], 1)
    return f
