/**
 * Untrusted input → typed messages. Every WebSocket frame goes through here
 * before the server touches it: anything malformed is rejected with a reason
 * instead of throwing deep inside a handler (which used to crash the process).
 *
 * Actions are only shape-checked here; whether one is *legal right now* is
 * decided by `matchLegal` against the engine's own legal-action list.
 */

import type { ClientMsg, Action, RuleConfig } from '@mahjong/shared';
import { LIMITS, REACTS } from '@mahjong/shared';

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const bad = (error: string): Result<never> => ({ ok: false, error });

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, lo: number, hi: number): x is number =>
  typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;

/** a display name: a string, control characters stripped, trimmed, capped */
export function cleanName(x: unknown): string {
  if (typeof x !== 'string') return '';
  const clean =
    x
      // look-alike forms folded (full-width letters, ligatures, styled maths letters)
      .normalize('NFKC')
      // control and format characters: bidi overrides (a name that reads
      // backwards), zero-width joiners and spaces (two names that look alike)
      .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu, '')
      // stacked combining marks (zalgo): at most two on a letter
      .replace(/(\p{M}{2})\p{M}+/gu, '$1')
      .replace(/\s+/gu, ' ')
      .trim();
  // by character, never splitting one in half
  return [...clean].slice(0, LIMITS.name).join('').trim();
}

/** only the rules the lobby exposes, each within its allowed values */
export function cleanRules(x: unknown): Partial<RuleConfig> | null {
  if (!isObj(x)) return null;
  const out: Partial<RuleConfig> = {};
  if ('length' in x) {
    if (x.length !== 'hanchan' && x.length !== 'tonpuusen') return null;
    out.length = x.length;
  }
  if ('aka' in x) {
    if (!isInt(x.aka, 0, 2)) return null;
    out.aka = x.aka;
  }
  if ('kuitan' in x) {
    if (typeof x.kuitan !== 'boolean') return null;
    out.kuitan = x.kuitan;
  }
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const ACTION_TYPES = new Set(['discard', 'tsumo', 'kyuushu', 'ankan', 'kakan', 'ron', 'pon', 'daiminkan', 'chi', 'pass']);

/** shape-check an action (not its legality) */
export function parseAction(x: unknown): Result<Action> {
  if (!isObj(x) || typeof x.type !== 'string' || !ACTION_TYPES.has(x.type)) return bad('bad action');
  if (!isInt(x.seat, 0, 3)) return bad('bad action seat');
  switch (x.type) {
    case 'discard':
      if (!isInt(x.tileId, 0, 135)) return bad('bad tile');
      if (x.riichi !== undefined && typeof x.riichi !== 'boolean') return bad('bad riichi flag');
      return ok({ type: 'discard', seat: x.seat, tileId: x.tileId, ...(x.riichi ? { riichi: true } : {}) });
    case 'ankan':
    case 'kakan':
      if (!isInt(x.kind, 0, 33)) return bad('bad kind');
      return ok({ type: x.type, seat: x.seat, kind: x.kind });
    case 'chi':
      if (!Array.isArray(x.tiles) || x.tiles.length !== 2 || !x.tiles.every((k) => isInt(k, 0, 33))) return bad('bad chi');
      return ok({ type: 'chi', seat: x.seat, tiles: [x.tiles[0] as number, x.tiles[1] as number], ...(x.red === true ? { red: true } : {}) });
    case 'pon':
      return ok({ type: 'pon', seat: x.seat, ...(x.red === true ? { red: true } : {}) });
    default:
      return ok({ type: x.type as 'tsumo' | 'kyuushu' | 'ron' | 'pon' | 'daiminkan' | 'pass', seat: x.seat });
  }
}

/**
 * The legal action this request corresponds to, or null. The engine trusts
 * whatever it is handed (an unoffered ron or pon used to be accepted), so the
 * server only ever applies actions taken from `legalActions(seat)`.
 * A discard may drop the riichi flag (discarding without declaring) but never
 * add one that wasn't offered.
 */
export function matchLegal(req: Action, legal: Action[]): Action | null {
  for (const a of legal) {
    if (a.type !== req.type) continue;
    switch (a.type) {
      case 'discard': {
        const r = req as Extract<Action, { type: 'discard' }>;
        if (a.tileId !== r.tileId) continue;
        if (r.riichi && !a.riichi) return null;
        return { type: 'discard', seat: a.seat, tileId: a.tileId, ...(r.riichi ? { riichi: true } : {}) };
      }
      case 'ankan':
      case 'kakan':
        if (a.kind !== (req as typeof a).kind) continue;
        return a;
      case 'chi': {
        const t = (req as typeof a).tiles;
        if (a.tiles[0] !== t[0] || a.tiles[1] !== t[1] || !!a.red !== !!(req as typeof a).red) continue;
        return a;
      }
      case 'pon':
        if (!!a.red !== !!(req as typeof a).red) continue;
        return a;
      default:
        return a;
    }
  }
  return null;
}

/** parse one raw frame into a client message */
export function parseClientMsg(raw: string): Result<ClientMsg> {
  let x: unknown;
  try {
    x = JSON.parse(raw);
  } catch {
    return bad('bad json');
  }
  if (!isObj(x) || typeof x.t !== 'string') return bad('bad message');
  switch (x.t) {
    case 'ping':
    case 'start':
    case 'next':
    case 'addbot':
    case 'back':
    case 'rematch':
    case 'record':
      return ok({ t: x.t });
    case 'join': {
      if (typeof x.table !== 'string' || !LIMITS.tableId.test(x.table)) return bad('bad table id');
      // tokens are server-issued UUIDs; anything else is ignored (a fresh one is issued)
      const token = typeof x.token === 'string' && UUID.test(x.token) ? x.token : undefined;
      if (x.seat !== undefined && !isInt(x.seat, 0, 3)) return bad('bad seat');
      return ok({
        t: 'join',
        table: x.table,
        name: cleanName(x.name),
        ...(token ? { token } : {}),
        ...(typeof x.seat === 'number' ? { seat: x.seat } : {}),
      });
    }
    case 'rules': {
      const rules = cleanRules(x.rules);
      return rules ? ok({ t: 'rules', rules }) : bad('bad rules');
    }
    case 'kick':
      return isInt(x.seat, 0, 3) ? ok({ t: 'kick', seat: x.seat }) : bad('bad seat');
    case 'coach':
      return typeof x.on === 'boolean' ? ok({ t: 'coach', on: x.on }) : bad('bad coach');
    case 'lock':
      return typeof x.on === 'boolean' ? ok({ t: 'lock', on: x.on }) : bad('bad lock');
    case 'clock':
      return x.preset === 'normal' || x.preset === 'relaxed' || x.preset === 'off' ? ok({ t: 'clock', preset: x.preset }) : bad('bad clock');
    case 'react':
      return isInt(x.r, 0, REACTS.length - 1) ? ok({ t: 'react', r: x.r }) : bad('bad react');
    case 'action': {
      const a = parseAction(x.action);
      return a.ok ? ok({ t: 'action', action: a.value }) : a;
    }
    default:
      return bad('unknown message');
  }
}
