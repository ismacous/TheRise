import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createNewGame } from '../src/sim/simulation';
import { deserialize, SAVE_VERSION, serialize } from '../src/sim/save';
import { memoryStore } from '../src/platform/storage';
import { ASIDE_KEY, BACKUP_KEY, DEAD_KEYS, SAVE_KEY, SaveSlot, V8_KEY } from '../src/platform/saveSlot';

const GEN = { seed: 'slot-test', width: 96, height: 96 };

function snapshot(treasury: number) {
  const sim = createNewGame(GEN);
  sim.world.treasury = treasury;
  return serialize(sim, GEN);
}

describe('save slot', () => {
  // An unreadable save is logged on purpose; keep the test output readable.
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('copies the previous save to the backup before each write', async () => {
    const store = memoryStore();
    const slot = new SaveSlot(store);
    expect(await slot.write(snapshot(111))).toBe(true);
    expect(store.data.has(BACKUP_KEY)).toBe(false);
    expect(await slot.write(snapshot(222))).toBe(true);
    expect(JSON.parse(store.data.get(BACKUP_KEY)!).treasury).toBe(111);
    expect(JSON.parse(store.data.get(SAVE_KEY)!).treasury).toBe(222);
  });

  it('never overwrites a save it could not read', async () => {
    const store = memoryStore();
    const first = new SaveSlot(store);
    await first.write(snapshot(111));
    await first.write(snapshot(222));
    store.data.set(SAVE_KEY, '{"version": 9, "buildings": [tronqué');

    // The app is reopened on a damaged save.
    const slot = new SaveSlot(store);
    const outcome = await slot.load((d) => deserialize(d));
    expect(outcome.kind).toBe('unreadable');
    if (outcome.kind !== 'unreadable') return;
    expect(outcome.code).toBe('damaged');
    expect(outcome.backup?.value.world.treasury).toBe(111);
    expect(slot.isLocked).toBe(true);

    // The autosave fires before the player has answered: nothing is written.
    expect(await slot.write(snapshot(999))).toBe(false);
    expect(store.data.get(SAVE_KEY)).toBe('{"version": 9, "buildings": [tronqué');
    expect(JSON.parse(store.data.get(BACKUP_KEY)!).treasury).toBe(111);

    // "La garder de côté": the damaged file moves aside, the slot reopens,
    // and the good backup is not pushed out by the unreadable file.
    await slot.setAside();
    expect(store.data.get(ASIDE_KEY)).toBe('{"version": 9, "buildings": [tronqué');
    expect(slot.isLocked).toBe(false);
    expect(await slot.write(snapshot(333))).toBe(true);
    expect(JSON.parse(store.data.get(SAVE_KEY)!).treasury).toBe(333);
    expect(JSON.parse(store.data.get(BACKUP_KEY)!).treasury).toBe(111);
  });

  it('treats a save that parses but cannot be rebuilt as unreadable', async () => {
    const data = snapshot(50);
    (data.buildings[0] as { def: string }).def = 'tour_disparue';
    const store = memoryStore({ [SAVE_KEY]: JSON.stringify(data) });
    const slot = new SaveSlot(store);
    const outcome = await slot.load((d) => deserialize(d));
    expect(outcome.kind).toBe('unreadable');
    expect(slot.isLocked).toBe(true);
    await slot.discard();
    expect(store.data.has(SAVE_KEY)).toBe(false);
    expect(slot.isLocked).toBe(false);
  });

  it('refuses a save from a newer version without touching it', async () => {
    const data = { ...snapshot(50), version: SAVE_VERSION + 1 };
    const text = JSON.stringify(data);
    const store = memoryStore({ [SAVE_KEY]: text });
    const slot = new SaveSlot(store);
    const outcome = await slot.load((d) => deserialize(d));
    expect(outcome.kind).toBe('unreadable');
    if (outcome.kind === 'unreadable') expect(outcome.code).toBe('too-new');
    expect(await slot.write(snapshot(1))).toBe(false);
    expect(store.data.get(SAVE_KEY)).toBe(text);
  });

  it('picks up a version 8 save, then clears the old keys', async () => {
    const v8 = readFileSync(new URL('./fixtures/save-v8.json', import.meta.url), 'utf8');
    const store = memoryStore({ [V8_KEY]: v8 });
    for (const key of DEAD_KEYS) store.data.set(key, '{"version": 5}');
    const slot = new SaveSlot(store);
    const outcome = await slot.load((d) => deserialize(d));
    expect(outcome.kind).toBe('ok');
    for (const key of DEAD_KEYS) expect(store.data.has(key), key).toBe(false);
    // Still there until the migrated village has been written.
    expect(store.data.get(V8_KEY)).toBe(v8);

    if (outcome.kind !== 'ok') return;
    expect(await slot.write(serialize(outcome.value, outcome.data.gen))).toBe(true);
    expect(store.data.has(V8_KEY)).toBe(false);
    expect(JSON.parse(store.data.get(SAVE_KEY)!).version).toBe(SAVE_VERSION);
    // The version 8 original is the backup of the first write.
    expect(store.data.get(BACKUP_KEY)).toBe(v8);
  });

  it('falls back to the backup when the save itself is missing', async () => {
    const store = memoryStore({ [BACKUP_KEY]: JSON.stringify(snapshot(77)) });
    const outcome = await new SaveSlot(store).load((d) => deserialize(d));
    expect(outcome.kind).toBe('ok');
    if (outcome.kind === 'ok') {
      expect(outcome.from).toBe('backup');
      expect(outcome.value.world.treasury).toBe(77);
    }
  });

  it('reports an empty slot', async () => {
    const outcome = await new SaveSlot(memoryStore()).load((d) => deserialize(d));
    expect(outcome.kind).toBe('empty');
  });
});
