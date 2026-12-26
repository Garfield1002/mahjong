#!/bin/sh
# Everything from the downloaded photos to client/src/lib/scan/tiles.bin (about an hour and a half on 28 cores, no GPU).
# MJ_DATA: the datasets (see README.md). MJ_WORK: scratch. PY: a python with torch, opencv, numpy, pillow.
set -e
cd "$(dirname "$0")"
PY=${PY:-python3}
$PY bootstrap.py   # which way up is each tile in the photos?
$PY sprites.py     # cut upright faces, tell red fives apart
$PY detector.py    # the finder
$PY reader.py      # the reader
$PY export.py      # -> tiles.bin and the test fixture
$PY bench_photos.py && npx tsx bench.ts
