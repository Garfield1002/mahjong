/** @mahjong/engine — pure, framework-free riichi mahjong logic. */

export * from './tiles.js';
export * from './rng.js';
export * from './wall.js';
export * from './shanten.js';
export * from './agari.js';
export * from './score.js';
export type * from './types.js';
export { GameEngine } from './game/engine.js';
export * from './game/types.js';
export { chooseBotAction, rateDiscards, type RatedDiscard, type DiscardRating } from './bot.js';
export { toMjaiLog, toMjaiTile, mjaiRecorder, type MjaiEvent, type MjaiRecorder } from './mjai.js';
export { replayThroughEngine, inferRules, type HandReplay } from './mjai-import.js';
export { mjaiForSeat, actionToMjai, mjaiToAction } from './mjai-player.js';
