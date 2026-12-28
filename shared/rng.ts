/**
 * Seeded random numbers, for anything that should be repeatable: a daily challenge where every
 * player gets the same sequence, or a test. Games that just want variety can keep Math.random.
 * No Phaser here.
 */

export interface Rng {
  /** A float in [0, 1), like Math.random. Detached-safe: pass \`rng.next\` wherever a () => number is expected. */
  next: () => number;
  /** A whole number from min to max, both included. */
  between: (min: number, max: number) => number;
  /** One item from a non-empty list. */
  pick: <T>(list: readonly T[]) => T;
  /** A shuffled copy of the list; the original is left alone. */
  shuffle: <T>(list: readonly T[]) => T[];
}

/** FNV-1a 32-bit hash of `text` from `seed` (the standard offset basis by default). */
export function fnv1a(text: string, seed = 0x811c9dc5): number {
  let h = seed;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** The choices an Rng offers, drawn from any source of floats in [0, 1): a seeded one, or Math.random. */
export function rngFrom(next: () => number): Rng {
  const between = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    between,
    pick: (list) => list[between(0, list.length - 1)],
    shuffle: (list) => {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) {
        const j = between(0, i);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

/** A small, fast generator (mulberry32). The same seed always produces the same sequence. */
export function createRng(seed: number | string): Rng {
  let state = typeof seed === 'number' ? seed >>> 0 : fnv1a(seed);
  return rngFrom(() => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
}
