/**
 * Where the game keeps its data on the device. Platform code, kept out of
 * `src/sim`: the simulation turns a village into JSON and back, and never
 * needs to know whether that JSON lands in Capacitor Preferences or in the
 * browser's localStorage.
 */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

let storePromise: Promise<KeyValueStore> | null = null;

/**
 * Uses Capacitor Preferences on device (survives WebView data clears better
 * than localStorage) and falls back to localStorage in the browser.
 */
export function getStore(): Promise<KeyValueStore> {
  if (storePromise) return storePromise;
  storePromise = (async () => {
    try {
      const mod = await import('@capacitor/preferences');
      const Preferences = mod.Preferences;
      // Probe it; on the web the plugin proxies to localStorage anyway.
      await Preferences.get({ key: '__probe' });
      return {
        async get(key) {
          const { value } = await Preferences.get({ key });
          return value ?? null;
        },
        async set(key, value) {
          await Preferences.set({ key, value });
        },
        async remove(key) {
          await Preferences.remove({ key });
        },
      } satisfies KeyValueStore;
    } catch {
      return localStore();
    }
  })();
  return storePromise;
}

function localStore(): KeyValueStore {
  return {
    async get(key) {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    async set(key, value) {
      window.localStorage.setItem(key, value);
    },
    async remove(key) {
      window.localStorage.removeItem(key);
    },
  };
}

/** An in-memory store, for the tests and for scripts run outside a browser. */
export function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    async get(key) {
      return data.get(key) ?? null;
    },
    async set(key, value) {
      data.set(key, value);
    },
    async remove(key) {
      data.delete(key);
    },
  };
}
