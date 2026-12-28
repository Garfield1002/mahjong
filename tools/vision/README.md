# Reading tiles from a photo

What `/?scan` runs, and how it was made. Two small nets, trained here, run in a
web worker on 7 KB of WebAssembly (`wasm/nn.c`). No photo leaves the device.

1. **The finder** (`detector.py`) looks at a zone and marks the middle of every tile
   face and its four corners, so a tilted tile is as good as a level one.
2. **The reader** (`reader.py`) gets one straightened 64×64 face and says which of 39
   things it is (34 kinds, three red fives, a back, not a riichi tile) and which of
   four ways up it lies.
3. `client/src/lib/scan/hand.ts` turns tiles into a hand: rows, calls (a sideways
   tile), closed kans (two backs), the winning tile (sideways, not part of a call).

The weights are 8-bit; both nets together are 0.5 MB (`client/src/lib/scan/tiles.bin`).

## Data

| Set | Used for | Licence |
| --- | --- | --- |
| [Mahjong Detection Tiles](https://www.kaggle.com/datasets/wilsonanthony/mahjong-detection-tiles) by wilsonanthony on Kaggle, an export of [mahjong-baq4s](https://universe.roboflow.com/jon-chan-gnsoa/mahjong-baq4s) by Jon Chan on Roboflow | training, both nets | CC BY 4.0 according to the notice inside it (the Kaggle page says CC0) |
| [Camerash/mahjong-dataset](https://github.com/Camerash/mahjong-dataset) | training: scans of upright faces | MIT |
| The game's own tile art, by FluffyStuff | training: upright faces | CC0 |
| [Mahjong hand photos taken with mobile camera](https://www.kaggle.com/datasets/shinz114514/mahjong-hand-photos-taken-with-mobile-camera) by shinz114514 | testing only; one photo is `tools/fixtures/hand.jpg` | MIT |

Changes made to the photos: cropped, straightened, unmirrored, recoloured and pasted
into made-up scenes. The photos themselves are not in this repository, apart from
that one.

The labels are upright boxes: no corners, no turn, no red fives, and about a third of
the photos are mirrored. So:

- `bootstrap.py` learns which way up a tile is from the upright scans, then reads the
  turn and mirroring off the photos, knowing what each tile is.
- `sprites.py` cuts out upright faces and tells red fives apart by their ink.
- `scenes.py` draws tables seen by a camera, with those faces on boxes. That is where
  corners, sideways tiles, backs and stacked kans come from.

## How well it reads

On the detection set's own photos held out of training, leaving out those that are
another export of a training photo:

| | |
| --- | --- |
| Finder: tiles found | 98–99% |
| Reader: right tile, of those found | 99.2% (6,956 faces) |
| Reader: right way up, of those found | 99.0% |

"Right way up" is against the turns `bootstrap.py` worked out, not a person's labels.

On phone photos from a set it never trained on, with 42 hands (574 tiles) written
down by eye (`bench.txt`), running the browser's own code (`bench.ts`):

| | |
| --- | --- |
| Hands with nothing to fix | 39 of 42 |
| Right tile | 97.6% |
| Right tile, lying the right way | 97.6% |

Read that second table with care. The nets never saw those photos, but the rules
around them (scales, rows, which row is the hand) were adjusted while looking at them,
so it flatters a little. When 21 of those hands were fresh, 18 came out right.

`bench-kans.ts` reads made-up photos of hands with a kan, laid six ways (two tiles
down at the ends or in the middle, one down, none down, open, added). Only one kan
in a real photo is in the bench.

Not measured: real photos of dora indicators (`bench-dora.ts` only checks that a tile
alone in a small zone reads the same as in the whole photo), and tile sets unlike
those above. Known to go wrong: a haku in deep shadow (read as face down), novelty
tiles, a hand photographed on end (read from the other end), and objects lying
against the row.

### Printed mats

A mat with characters, flowers and dice printed on it used to pass for tiles. The nets
were tuned further (finder 2,200 steps, reader 2,000) with a photo of one such mat among
the made-up backgrounds. `bench_mat.py` and `bench-mat.ts` count the ghosts, in 100
made-up hands lying on the upper half of that mat and 60 bare pieces of it:

| | Before | After |
| --- | --- | --- |
| Ghosts among the hands | 890 | 157 |
| Ghosts on the bare mat | 693 | 116 |
| Tiles found, of 1,449 | 1,422 | 1,430 |

The mat was trained on, so this flatters. Tuned on the lower half only, and stopped
early, the ghosts among the hands on the upper half were 507. Other mats weren't tried,
nor real photos of hands on this one. What's left is mostly read as 3p, 4p and 5p,
probably the printed dice.

## Retraining

You need Python with torch, opencv, numpy and pillow, and the sets unpacked under
`$MJ_DATA`:

```
kaggle_cc0/x/{train,valid,test}/   the Kaggle detection set
mahjong-dataset/                   a clone of Camerash/mahjong-dataset
kaggle_mobile/x/                   the test photos
mats/*.png                         optional: printed mats with no tiles on them, a tile about 135 px wide
```

Then `MJ_DATA=… MJ_WORK=… PY=… ./train.sh`: about an hour and a half on 28 CPU cores,
no GPU. It ends by writing `tiles.bin`, the fixture that checks the browser's
arithmetic against PyTorch's, and the bench above. `wasm/build.sh` rebuilds the
kernels and needs clang with wasm32 and wasm-ld.

The shipped weights predate one fix: `sprites.py` used to cut red fives from the
held-out photos too. Without any fives the reader's score is the same (99.3%).
The scripts also now drop a held-out photo's twins from the training set.

To tune the shipped weights instead of starting over, give a script the old ones and a
lower rate: `LR=6e-4 ITERS=1200 python detector.py old/detector.pt`. `JOBS` and `THREADS`
keep it from taking the whole machine. `export.py try.bin` writes weights to try, and the
benches take that file; `SHARD=0/6` runs a sixth of a bench.
