# Scoring oracle

Checks the engine's yaku, han, fu and points against the Python
[`mahjong`](https://pypi.org/project/mahjong/) package, set to Tenhou rules (open
tanyao, single yakuman for the special waits, kazoe yakuman, no kiriage).

```bash
python3 -m venv /tmp/mj && /tmp/mj/bin/pip install mahjong==2.3.0
npx tsx tools/oracle/gen.ts 60000 7 > /tmp/hands.jsonl   # count, seed
/tmp/mj/bin/python tools/oracle/compare.py /tmp/hands.jsonl
```

It prints `hands N agree N mismatch {}`, followed by every disagreement if there
are any. On 60 000 hands (seed 7) the two agree on every hand.
