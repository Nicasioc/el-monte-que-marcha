/** Everything this phone remembers goes under one key, as an object with one entry per slot. */
const STORAGE_KEY = 'monte-que-marcha-2';

export type Slot<T> = { load(): T | null; save(value: T | null): void };

function readAll(): Record<string, unknown> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '');
    if (all && typeof all === 'object') return { ...all };
  } catch { /* nothing saved */ }
  return {};
}

/** One saved thing. Whoever loads it checks it: an earlier version may have written it. */
export const slot = <T>(name: string): Slot<T> => ({
  load: () => (readAll()[name] ?? null) as T | null,
  save(value) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readAll(), [name]: value }));
    } catch { /* the game still works, it just is not saved */ }
  },
});
