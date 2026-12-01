/** which lessons you've finished, kept on this device */
import { writable } from 'svelte/store';

const KEY = 'mahjong.course';

function load(): string[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const finished = writable<string[]>(load());

export function finish(id: string): void {
  finished.update((ids) => {
    if (ids.includes(id)) return ids;
    const next = [...ids, id];
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* storage blocked: progress just isn't kept */
    }
    return next;
  });
}
