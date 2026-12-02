/**
 * A card per yaku, by its name on the win card: what it is, an example
 * winning hand, and what it's worth. The coach opens these from a route's
 * name, and the win card from each yaku line.
 */
export interface YakuCardInfo {
  /** one sentence: what makes it */
  how: string;
  /** an example winning hand (parseHand notation), set by set */
  hand?: string;
  /** which of the hand's sets make the yaku (by position); the others show
   *  greyed out. Left out: every tile matters (a flush, all simples…) */
  key?: number[];
  /** "2 han closed · 1 open" */
  han: string;
}

export const YAKU_CARDS: Record<string, YakuCardInfo> = {
  Riichi: { how: 'Declare it on a closed tenpai hand: you pay 1 000 and your hand locks, but it now has a yaku.', hand: '234m 567p 789s 33p 456s', han: '1 han · closed only' },
  'Menzen tsumo': { how: 'Win a closed hand by drawing the winning tile yourself.', hand: '234m 567p 789s 33p 456s', han: '1 han · closed only' },
  Ippatsu: { how: 'Win within one go-around after declaring riichi, before any call.', han: '1 han · with riichi' },
  Pinfu: { how: 'Four runs, a pair that isn’t a value honor, and a two-sided wait: the plainest hand there is.', hand: '234m 567m 345p 678s 99p', han: '1 han · closed only' },
  Tanyao: { how: 'Only tiles 2 to 8: no ends, no honors. Works open too.', hand: '234m 456p 678s 333m 55s', han: '1 han · closed or open' },
  Iipeikou: { how: 'The same run twice, in the same suit.', hand: '223344m 567p 789s 55p', key: [0], han: '1 han · closed only' },
  'Yakuhai (haku)': { how: 'A triplet of white dragons.', hand: '555z 234m 678p 345s 11p', key: [0], han: '1 han · closed or open' },
  'Yakuhai (hatsu)': { how: 'A triplet of green dragons.', hand: '666z 234m 678p 345s 11p', key: [0], han: '1 han · closed or open' },
  'Yakuhai (chun)': { how: 'A triplet of red dragons.', hand: '777z 234m 678p 345s 11p', key: [0], han: '1 han · closed or open' },
  'Yakuhai (round wind)': { how: 'A triplet of the round’s wind (East in the East round).', hand: '111z 234m 678p 345s 11p', key: [0], han: '1 han · closed or open' },
  'Yakuhai (seat wind)': { how: 'A triplet of your own seat’s wind (the dealer is East).', hand: '222z 234m 678p 345s 11p', key: [0], han: '1 han · closed or open' },
  'Sanshoku doujun': { how: 'The same run in all three suits.', hand: '234m 234p 234s 678m 99p', key: [0, 1, 2], han: '2 han closed · 1 open' },
  Ittsuu: { how: '1-2-3, 4-5-6 and 7-8-9, all in one suit.', hand: '123m 456m 789m 345p 55s', key: [0, 1, 2], han: '2 han closed · 1 open' },
  Toitoi: { how: 'Four triplets and a pair: no runs at all.', hand: '222m 555p 888s 111z 33p', han: '2 han · closed or open' },
  Chiitoitsu: { how: 'Seven different pairs.', hand: '11m 33m 55p 77p 99s 22z 66z', han: '2 han · closed only' },
  Chanta: { how: 'Every set and the pair hold a 1, a 9 or an honor.', hand: '123m 789p 111z 999s 55z', han: '2 han closed · 1 open' },
  Junchan: { how: 'Every set and the pair hold a 1 or a 9, and no honors at all.', hand: '123m 789m 123p 999s 11s', han: '3 han closed · 2 open' },
  Sanankou: { how: 'Three triplets you made without calling.', hand: '222m 555p 888s 345m 11p', key: [0, 1, 2], han: '2 han · closed or open' },
  'Sanshoku doukou': { how: 'The same triplet in all three suits.', hand: '333m 333p 333s 789m 55z', key: [0, 1, 2], han: '2 han · closed or open' },
  Shousangen: { how: 'Two dragon triplets and a pair of the third dragon (and the two triplets count too).', hand: '555z 666z 77z 123m 456p', key: [0, 1, 2], han: '2 han, +2 for the triplets' },
  Honroutou: { how: 'Only 1s, 9s and honors.', hand: '111m 999p 111s 222z 99s', han: '2 han · closed or open' },
  Honitsu: { how: 'One suit plus honors, nothing else.', hand: '123p 456p 789p 111z 55z', han: '3 han closed · 2 open' },
  Chinitsu: { how: 'One suit and nothing else.', hand: '123p 345p 666p 789p 99p', han: '6 han closed · 5 open' },
  Ryanpeikou: { how: 'Two different runs, each twice.', hand: '223344m 667788p 55s', key: [0, 1], han: '3 han · closed only' },
  'Double riichi': { how: 'Riichi on your very first discard.', han: '2 han · closed only' },
  Haitei: { how: 'Win by drawing the last tile of the wall.', han: '1 han' },
  Houtei: { how: 'Win on the very last discard of the hand.', han: '1 han' },
  'Rinshan kaihou': { how: 'Win on the replacement tile drawn after a kan.', han: '1 han' },
  Chankan: { how: 'Win on the tile someone adds to their pon to make a kan.', han: '1 han' },
  Dora: { how: 'Each tile matching the dora (the one after the indicator) is worth a han. Not a yaku: you still need one.', han: '1 han each' },
  'Aka dora': { how: 'Each red five is worth a han. Not a yaku.', han: '1 han each' },
  'Ura dora': { how: 'After a riichi win, the tile under each indicator counts as dora too.', han: '1 han each' },
  'Kokushi musou': { how: 'One of each 1, 9 and honor, plus one more of any of them.', hand: '19m 19p 19s 1234567z 1m', han: 'Yakuman' },
  Daisangen: { how: 'Triplets of all three dragons.', hand: '555z 666z 777z 234m 11p', key: [0, 1, 2], han: 'Yakuman' },
  Suuankou: { how: 'Four triplets made without calling.', hand: '222m 555p 888s 111z 33p', han: 'Yakuman' },
};
