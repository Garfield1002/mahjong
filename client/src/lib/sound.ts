/**
 * Table sounds, synthesized with Web Audio (no files to download or license):
 * a wooden clack for discards, knocks for calls, a taiko strike for riichi, a
 * sting for wins, a soft tick when it's your turn, a heartbeat thump in the
 * last tiles. Off until the player turns it on (remembered per device); the
 * audio context starts on that tap, as browsers require.
 */

import { writable, get } from 'svelte/store';

const KEY = 'mahjong.sound';
export const soundOn = writable(typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1');

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function audio(): AudioContext | null {
  if (!get(soundOn)) return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export function toggleSound(): void {
  const on = !get(soundOn);
  soundOn.set(on);
  localStorage.setItem(KEY, on ? '1' : '0');
  if (on) play('tick'); // the tap that turns it on also unlocks audio
}

/** a short burst of filtered noise: the body of wood and drum sounds */
function noise(c: AudioContext, at: number, dur: number, freq: number, q: number, gain: number): void {
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master!);
  src.start(at);
}

/** a decaying sine, optionally sliding in pitch (knocks, taiko, bells) */
function tone(c: AudioContext, at: number, f0: number, f1: number, dur: number, gain: number, type: OscillatorType = 'sine'): void {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(master!);
  o.start(at);
  o.stop(at + dur + 0.02);
}

export type Sound = 'discard' | 'call' | 'riichi' | 'win' | 'limit' | 'yakuman' | 'tick' | 'dora' | 'beat' | 'offer' | 'hurry' | 'react';

export function play(s: Sound): void {
  const c = audio();
  if (!c) return;
  const t = c.currentTime + 0.01;
  const v = 0.9 + Math.random() * 0.2; // a little variety, like real tiles
  switch (s) {
    case 'discard': // tile on felt: a dry wooden clack
      noise(c, t, 0.05, 2400 * v, 6, 0.9);
      tone(c, t, 900 * v, 600 * v, 0.06, 0.25, 'triangle');
      break;
    case 'call': // two quick woodblock knocks
      tone(c, t, 700, 520, 0.09, 0.45, 'triangle');
      tone(c, t + 0.11, 820, 600, 0.11, 0.5, 'triangle');
      noise(c, t, 0.03, 3000, 8, 0.4);
      break;
    case 'riichi': // a taiko strike with a stick clack on top
      tone(c, t, 120, 55, 0.6, 0.9);
      noise(c, t, 0.12, 180, 1.2, 0.8);
      noise(c, t, 0.03, 3200, 6, 0.5);
      break;
    case 'win': // taiko + a rising bell
      tone(c, t, 110, 50, 0.7, 0.9);
      noise(c, t, 0.14, 200, 1.2, 0.8);
      tone(c, t + 0.12, 880, 880, 1.2, 0.18);
      tone(c, t + 0.12, 1320, 1320, 0.9, 0.1);
      tone(c, t + 0.24, 1760, 1760, 0.8, 0.07);
      break;
    case 'limit': // a mangan or more: two taiko strikes and a full bell chord as the seal lands
      tone(c, t, 115, 50, 0.7, 0.95);
      noise(c, t, 0.14, 200, 1.2, 0.85);
      tone(c, t + 0.34, 95, 42, 0.9, 1);
      noise(c, t + 0.34, 0.18, 170, 1.1, 0.9);
      for (const [f, g] of [[659, 0.16], [880, 0.14], [1319, 0.1], [1760, 0.07]] as const) tone(c, t + 0.36, f, f, 1.6, g);
      break;
    case 'yakuman': {
      // a temple gong (low, long, a little inharmonic), then a rising bell
      // phrase in the miyako-bushi scale, and a last shimmer
      tone(c, t, 62, 58, 3.6, 1);
      tone(c, t, 124 * 1.01, 118, 3.2, 0.35);
      tone(c, t, 171, 165, 2.6, 0.2);
      noise(c, t, 0.35, 140, 0.9, 0.9);
      const phrase = [659, 698, 880, 988, 1047, 1319];
      phrase.forEach((f, i) => tone(c, t + 0.9 + i * 0.16, f, f, 1.4, 0.16));
      for (const [f, g] of [[1319, 0.12], [1976, 0.08], [2637, 0.05]] as const) tone(c, t + 1.95, f, f, 2.2, g);
      tone(c, t + 1.95, 98, 45, 1.2, 0.8);
      noise(c, t + 1.95, 0.2, 180, 1.1, 0.7);
      break;
    }
    case 'tick': // your turn: a small high woodblock
      tone(c, t, 1500, 1200, 0.05, 0.18, 'triangle');
      break;
    case 'dora': // a new dora: a single soft bell
      tone(c, t, 1320, 1320, 0.7, 0.12);
      tone(c, t, 1980, 1980, 0.5, 0.05);
      break;
    case 'offer': // a call is offered to you: two rising bell notes, hard to miss
      tone(c, t, 988, 988, 0.25, 0.22);
      tone(c, t + 0.1, 1319, 1319, 0.35, 0.22);
      break;
    case 'hurry': // the last seconds of your clock: a sharp woodblock
      tone(c, t, 2000, 1700, 0.04, 0.3, 'square');
      break;
    case 'react': // a stamp pressed onto paper: a soft, muffled pat
      noise(c, t, 0.06, 700 * v, 1.5, 0.35);
      tone(c, t, 260 * v, 180 * v, 0.08, 0.18);
      break;
    case 'beat': // the last tiles: a low heartbeat thump
      tone(c, t, 70, 45, 0.25, 0.7);
      tone(c, t + 0.16, 65, 42, 0.22, 0.5);
      break;
  }
}
