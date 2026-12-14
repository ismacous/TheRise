import { parseSave, SaveFormatError, type SaveData, type SaveErrorCode } from '../sim/save';
import type { KeyValueStore } from './storage';

/** The village. The key no longer carries the version: migrations do. */
export const SAVE_KEY = 'therise.save';
/** The last good save before the current one, rewritten before each write. */
export const BACKUP_KEY = 'therise.save.backup';
/** Where an unreadable save is put when the player chooses to keep it. */
export const ASIDE_KEY = 'therise.save.unreadable';
/** Where version 8 kept the village; read once, migrated, then cleared. */
export const V8_KEY = 'therise.save.v8';
/** Versions 3 to 7, written before migrations existed: unreadable for good. */
export const DEAD_KEYS = ['therise.save.v3', 'therise.save.v4', 'therise.save.v5', 'therise.save.v6', 'therise.save.v7'];

export interface Loaded<T> {
  value: T;
  data: SaveData;
}

export type LoadOutcome<T> =
  | { kind: 'empty' }
  | ({ kind: 'ok'; from: 'main' | 'backup' } & Loaded<T>)
  | {
      kind: 'unreadable';
      code: SaveErrorCode;
      /** What to tell the player, in French. */
      message: string;
      /** The backup, when it could be read. */
      backup: Loaded<T> | null;
    };

/**
 * The one save slot, and the rules that keep it from ever being lost:
 *
 * - every write first copies the current save to `BACKUP_KEY`, as long as it
 *   is a save the game can read (an unreadable one never pushes out a good
 *   backup);
 * - a save that cannot be read **locks** the slot: nothing is written until
 *   the player has said what to do with it (`setAside` or `discard`).
 */
export class SaveSlot {
  private locked = false;
  /** Key of the unreadable save that locked the slot. */
  private unreadableKey: string | null = null;
  /** Text of the last write, known to be readable without parsing it again. */
  private lastWritten: string | null = null;
  private legacyCleared = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly store: KeyValueStore) {}

  /** True while an unreadable save waits for the player's decision. */
  get isLocked(): boolean {
    return this.locked;
  }

  async hasSave(): Promise<boolean> {
    return (await this.store.get(SAVE_KEY)) !== null || (await this.store.get(V8_KEY)) !== null;
  }

  /**
   * Reads the save and builds the game from it with `build` (which may throw:
   * a save that parses but cannot be rebuilt is as unreadable as broken JSON).
   */
  async load<T>(build: (data: SaveData) => T): Promise<LoadOutcome<T>> {
    let key = SAVE_KEY;
    let raw: string | null;
    try {
      for (const dead of DEAD_KEYS) await this.store.remove(dead);
      raw = await this.store.get(SAVE_KEY);
      if (raw === null) {
        key = V8_KEY;
        raw = await this.store.get(V8_KEY);
      }
    } catch (err) {
      // Not knowing whether there is a save is no reason to write over one.
      console.warn('Stockage illisible', err);
      this.locked = true;
      return {
        kind: 'unreadable',
        code: 'damaged',
        message: 'Le stockage de l’appareil n’a pas répondu.',
        backup: null,
      };
    }
    if (raw === null) {
      // No save but a backup: the save was lost between two writes.
      const backup = await this.tryBackup(build);
      return backup ? { kind: 'ok', from: 'backup', ...backup } : { kind: 'empty' };
    }

    try {
      const data = parseSave(raw);
      const value = build(data);
      return { kind: 'ok', from: 'main', value, data };
    } catch (err) {
      console.warn('Sauvegarde illisible', err);
      this.locked = true;
      this.unreadableKey = key;
      const code: SaveErrorCode = err instanceof SaveFormatError ? err.code : 'damaged';
      const message =
        err instanceof SaveFormatError ? err.message : 'La sauvegarde n’a pas pu être relue par cette version du jeu.';
      return { kind: 'unreadable', code, message, backup: await this.tryBackup(build) };
    }
  }

  private async tryBackup<T>(build: (data: SaveData) => T): Promise<Loaded<T> | null> {
    try {
      const raw = await this.store.get(BACKUP_KEY);
      if (raw === null) return null;
      const data = parseSave(raw);
      return { value: build(data), data };
    } catch (err) {
      console.warn('Copie de secours illisible', err);
      return null;
    }
  }

  /**
   * Writes the village. Refuses (resolves false) while the slot is locked.
   * Writes are queued, so an autosave and a save on leaving never interleave.
   */
  write(data: SaveData): Promise<boolean> {
    const run = this.queue.then(() => this.doWrite(data));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async doWrite(data: SaveData): Promise<boolean> {
    if (this.locked) return false;
    const text = JSON.stringify(data);
    const current = (await this.store.get(SAVE_KEY)) ?? (await this.store.get(V8_KEY));
    if (current !== null && current !== text && this.isReadable(current)) {
      await this.store.set(BACKUP_KEY, current);
    }
    await this.store.set(SAVE_KEY, text);
    this.lastWritten = text;
    if (!this.legacyCleared) {
      // The version 8 save is migrated into SAVE_KEY now (and still in the
      // backup): the old key can go.
      await this.store.remove(V8_KEY);
      this.legacyCleared = true;
    }
    return true;
  }

  private isReadable(text: string): boolean {
    if (text === this.lastWritten) return true;
    try {
      parseSave(text);
      return true;
    } catch {
      return false;
    }
  }

  /** Keeps the unreadable save under `ASIDE_KEY` and unlocks the slot. */
  async setAside(): Promise<void> {
    if (this.unreadableKey) {
      const raw = await this.store.get(this.unreadableKey);
      if (raw !== null) await this.store.set(ASIDE_KEY, raw);
      await this.store.remove(this.unreadableKey);
    }
    this.unlock();
  }

  /** Deletes the unreadable save and unlocks the slot. */
  async discard(): Promise<void> {
    if (this.unreadableKey) await this.store.remove(this.unreadableKey);
    this.unlock();
  }

  private unlock(): void {
    this.locked = false;
    this.unreadableKey = null;
  }
}
