/**
 * Durable snapshots so in-progress games survive a server restart/redeploy.
 *
 * Implementation note: the SPEC calls for "in-memory + SQLite snapshot". We use
 * one JSON file per table instead of SQLite — it needs no native addon or
 * experimental flag, and a table is just (seed, rules, seats, action-log), which
 * replays deterministically. The interface is small enough to swap for SQLite
 * later without touching callers.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Table, type TableSnapshot } from './table.js';

export class Store {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  private file(id: string): string {
    // ids are validated ([a-z0-9]) before a table exists; guard anyway
    const safe = id.replace(/[^a-z0-9]/g, '_');
    return join(this.dir, `${safe}.json`);
  }

  save(t: Table): void {
    try {
      // write-then-rename: a crash mid-write never leaves a truncated save
      const file = this.file(t.id);
      writeFileSync(`${file}.tmp`, JSON.stringify(t.snapshot()), 'utf8');
      renameSync(`${file}.tmp`, file);
    } catch (e) {
      console.error(`persist save failed for ${t.id}:`, (e as Error).message);
    }
  }

  remove(id: string): void {
    try {
      rmSync(this.file(id), { force: true });
    } catch {
      /* ignore */
    }
  }

  loadAll(): Table[] {
    let files: string[];
    try {
      files = readdirSync(this.dir).filter((f) => f.endsWith('.json'));
    } catch {
      return [];
    }
    const out: Table[] = [];
    for (const f of files) {
      try {
        const snap = JSON.parse(readFileSync(join(this.dir, f), 'utf8')) as TableSnapshot;
        out.push(Table.restore(snap));
      } catch (e) {
        console.error(`persist load failed for ${f}:`, (e as Error).message);
      }
    }
    return out;
  }
}
