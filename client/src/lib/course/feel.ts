/**
 * The table's callouts for games played in the browser (the course): a call
 * banner, the riichi cut-in, the sounds — what net.ts does for server events.
 */
import type { GameEvent } from '@mahjong/engine';
import { pushToast } from '../net';
import { showCutin } from '../fx';
import { play } from '../sound';
import { NAMES } from './runner';

const CALL: Record<string, [string, string]> = {
  pon: ['pon', '碰'],
  chi: ['chi', '吃'],
  daiminkan: ['kan', '槓'],
  ankan: ['kan', '槓'],
  kakan: ['kan', '槓'],
};
const SIDES = ['you', 'right', 'top', 'left'] as const;

/** you are seat 0 in the course */
export function showTableEvents(events: GameEvent[]): void {
  for (const ev of events) {
    if (ev.type === 'discard') play('discard');
    else if (ev.type === 'riichi') showCutin(NAMES[ev.seat]!, ev.seat === 0);
    else if (ev.type === 'call') {
      play('call');
      const [word, kana] = CALL[ev.kind] ?? [ev.kind, undefined];
      pushToast({ tone: 'call', name: NAMES[ev.seat]!, word, kana, tile: ev.tile?.kind, side: SIDES[ev.seat % 4]! });
    } else if (ev.type === 'dora') {
      play('dora');
      pushToast({ tone: 'dora', name: '', word: 'new dora', tile: ev.indicator, side: 'center' });
    }
  }
}
