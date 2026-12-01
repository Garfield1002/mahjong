# Score the hands tools/oracle/gen.ts wrote with the Python `mahjong` package (Tenhou
# options: open tanyao, single yakuman for special waits, kazoe yakuman, no kiriage)
# and report every hand where the two disagree. Usage: see tools/oracle/README.md
import json, sys, collections
from mahjong.hand_calculating.hand import HandCalculator
from mahjong.hand_calculating.hand_config import HandConfig, OptionalRules
from mahjong.meld import Meld

opts = OptionalRules(has_open_tanyao=True, has_aka_dora=False, has_double_yakuman=False,
                     kazoe_limit=0, kiriage=False, fu_for_open_pinfu=True, fu_for_pinfu_tsumo=False)
mism = collections.Counter(); examples = collections.defaultdict(list); n = 0; agree = 0

def alloc():
    used = collections.Counter()
    def take(k):
        i = used[k]; used[k] += 1
        assert i < 4, k
        return k * 4 + i
    return take

S = lambda k: ('123456789'[k % 9] + 'mps'[k // 9]) if k < 27 else 'ESWNPFC'[k - 27]
for line in open(sys.argv[1]):
    d = json.loads(line); inp = d['input']; res = d['res']; n += 1
    take = alloc()
    tiles = []; melds = []
    for m in inp['melds']:
        ids = [take(k) for k in m['tiles']]
        tiles += ids
        t = {'chi': Meld.CHI, 'pon': Meld.PON, 'minkan': Meld.KAN, 'ankan': Meld.KAN}[m['type']]
        melds.append(Meld(meld_type=t, tiles=ids, opened=m['type'] != 'ankan'))
    win_id = None
    for k, c in enumerate(inp['concealed']):
        for _ in range(c):
            i = take(k); tiles.append(i)
            if k == inp['winTile'] and win_id is None: win_id = i
    dora = [take_ind for take_ind in [k * 4 + 3 for k in inp['doraIndicators']]]
    ura = [k * 4 + 3 for k in inp['uraIndicators']]
    cfg = HandConfig(is_tsumo=inp['winType'] == 'tsumo', is_riichi=inp['riichi'] or inp['doubleRiichi'],
                     is_daburu_riichi=inp['doubleRiichi'], is_ippatsu=inp['ippatsu'], is_haitei=inp['haitei'],
                     is_houtei=inp['houtei'], is_rinshan=inp['rinshan'], is_tenhou=inp.get('tenhou',False), is_chiihou=inp.get('chiihou',False), player_wind=inp['seatWind'], round_wind=inp['roundWind'], options=opts)
    r = HandCalculator.estimate_hand_value(tiles, win_id, melds=melds, dora_indicators=dora, config=cfg,
                                           ura_dora_indicators=ura)
    if r.error:
        py = ('noagari', r.error)
        ok = not res['agari']
    else:
        total = r.cost['main'] + r.cost['additional'] * (1 if inp['winType'] == 'ron' else (2 if inp['seatWind'] != 27 else 2))
        if inp['winType'] == 'tsumo' and inp['seatWind'] == 27: total = r.cost['main'] * 3
        elif inp['winType'] == 'tsumo': total = r.cost['main'] + r.cost['additional'] * 2
        else: total = r.cost['main']
        py = (r.han, r.fu, total, [str(y) for y in r.yaku])
        ok = res['agari'] and res['points'] == total and (res['yakuman'] > 0 or (res['han'] == r.han and res['fu'] == r.fu))
    if ok: agree += 1
    else:
        key = 'py-noagari:' + str(py[1]) if not isinstance(py[0], int) else ('engine-noagari' if not res['agari'] else 'diff')
        mism[key] += 1
        if len(examples[key]) < 100000:
            hs = ''.join(S(k) * c for k, c in enumerate(inp['concealed']))
            examples[key].append({'hand': hs, 'melds': [(m['type'], S(m['low'])) for m in inp['melds']], 'win': S(inp['winTile']),
                                  'type': inp['winType'], 'seat': S(inp['seatWind']), 'round': S(inp['roundWind']),
                                  'riichi': inp['riichi'] or inp['doubleRiichi'], 'engine': res, 'python': py})
print('hands', n, 'agree', agree, 'mismatch', dict(mism))
for k, v in examples.items():
    print('==', k)
    for e in v: print(json.dumps(e))
