/**
 * The 136-tile wall: deterministic build + shuffle from a seed, dealing, drawing,
 * dead wall, rinshan tiles, and dora/ura indicators.
 *
 * Dead-wall layout (14 tiles), disjoint regions so reveals never collide:
 *   [0..3]   rinshan draw tiles (up to 4 kans)
 *   [4..8]   dora indicators      (1 initial + up to 4 kan-dora)
 *   [9..13]  ura-dora indicators  (mirrors the dora indicators)
 */

import { kindOf } from './tiles.js';
import { mulberry32, shuffleInPlace, shuffleUniform, seededUint32 } from './rng.js';

export interface WallTile {
  id: number; // 0..135, stable identity
  kind: number; // 0..33
  red: boolean; // aka dora
}

export interface DealResult {
  hands: WallTile[][]; // 4 hands of 13 tiles (seat order E,S,W,N)
}

export class Wall {
  readonly tiles: WallTile[]; // draw order; front = index 0
  private drawPos = 0; // next live-wall draw index
  private liveEnd: number; // exclusive end of live wall
  private deadWall: WallTile[];
  private kanCount = 0;

  private constructor(tiles: WallTile[]) {
    this.tiles = tiles;
    // last 14 tiles form the dead wall
    this.liveEnd = tiles.length - 14;
    this.deadWall = tiles.slice(this.liveEnd);
  }

  static build(seed: number | string, opts: { akaPerSuit?: number } = {}): Wall {
    const akaPerSuit = opts.akaPerSuit ?? 1;
    const tiles: WallTile[] = [];
    let id = 0;
    for (let kind = 0; kind < 34; kind++) {
      for (let copy = 0; copy < 4; copy++) {
        tiles.push({ id: id++, kind, red: false });
      }
    }
    // mark red fives: the first `akaPerSuit` copies of 5m/5p/5s
    for (const suit of ['m', 'p', 's'] as const) {
      const five = kindOf(suit, 5);
      let marked = 0;
      for (const t of tiles) {
        if (t.kind === five && marked < akaPerSuit) {
          t.red = true;
          marked++;
        }
      }
    }
    // string seeds: SHA-256 -> xoshiro128**, exactly uniform shuffle (2^128
    // walls); numeric seeds keep the small generator
    if (typeof seed === 'number') shuffleInPlace(tiles, mulberry32(seed));
    else shuffleUniform(tiles, seededUint32(seed));
    return new Wall(tiles);
  }

  /** Deal 13 tiles to each of 4 seats from the front of the live wall. */
  deal(): DealResult {
    const hands: WallTile[][] = [[], [], [], []];
    for (let round = 0; round < 13; round++) {
      for (let seat = 0; seat < 4; seat++) {
        hands[seat]!.push(this.drawRaw());
      }
    }
    return { hands };
  }

  private drawRaw(): WallTile {
    if (this.drawPos >= this.liveEnd) throw new Error('live wall exhausted');
    return this.tiles[this.drawPos++]!;
  }

  /** Number of live tiles remaining to be drawn (0 => haitei was the last). */
  liveRemaining(): number {
    return this.liveEnd - this.drawPos;
  }

  /** Draw one tile from the live wall. */
  draw(): WallTile {
    return this.drawRaw();
  }

  /** True if the next/last draw is the final live tile (haitei condition). */
  isLastDraw(): boolean {
    return this.liveRemaining() === 0;
  }

  /** True while a rinshan tile is still available (fewer than 4 kans made). */
  canRinshan(): boolean {
    return this.kanCount < 4;
  }

  /**
   * Draw a replacement tile after a kan. Caller is responsible for reveal timing
   * of the new kan-dora per rules (ankan: immediate; minkan/kakan: after discard).
   */
  drawRinshan(): WallTile {
    if (this.kanCount >= 4) throw new Error('no rinshan tiles left');
    const t = this.deadWall[this.kanCount]!;
    this.kanCount++;
    // a rinshan draw consumes one tile from the live wall's tail to keep the count
    this.liveEnd--;
    return t;
  }

  /** kan-dora held back: an open/added kan's indicator turns over after the discard */
  private heldKanDora = 0;
  /** hold back the newest kan's indicator (open or added kan) */
  holdKanDora(): void {
    this.heldKanDora = 1;
  }
  /** turn over every held kan-dora; returns the newly shown indicator kinds */
  revealKanDora(): number[] {
    const before = this.revealedIndicatorCount();
    this.heldKanDora = 0;
    return this.doraIndicators().slice(before);
  }

  /** Reveal count: 1 initial dora indicator + one per kan made, minus any held back. */
  revealedIndicatorCount(): number {
    return 1 + this.kanCount - this.heldKanDora;
  }

  /** The currently revealed dora indicator kinds. */
  doraIndicators(): number[] {
    const n = this.revealedIndicatorCount();
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(this.deadWall[4 + i]!.kind);
    return out;
  }

  /** Ura-dora indicator kinds (same count as dora); only shown to a riichi winner. */
  uraIndicators(): number[] {
    const n = this.revealedIndicatorCount();
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(this.deadWall[9 + i]!.kind);
    return out;
  }
}
