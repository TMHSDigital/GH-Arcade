import { describe, expect, it } from 'vitest';
import { createRng, fnv1a } from './rng';

const take = (seed: number | string, n = 8) => {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => rng.next());
};

describe('fnv1a', () => {
  it('matches standard 32-bit FNV-1a vectors and accepts a custom seed', () => {
    expect(fnv1a('')).toBe(0x811c9dc5);
    expect(fnv1a('a')).toBe(0xe40c292c);
    expect(fnv1a('foobar')).toBe(0xbf9cf968);
    expect(fnv1a('a', 0x01000193)).toBe(0x85030ff6);
  });
});

describe('createRng', () => {
  it('pins the first four values of a numeric seed for replay compatibility', () => {
    // Changing this sequence changes daily games and shared replays.
    expect(take(42, 4)).toEqual([2581720956, 1925393290, 3661312704, 2876485805].map((n) => n / 2 ** 32));
  });

  it('gives the same sequence for the same seed', () => {
    expect(take(42)).toEqual(take(42));
    expect(take('2026-11-12')).toEqual(take('2026-11-12'));
  });

  it('gives different sequences for different seeds', () => {
    expect(take(1)).not.toEqual(take(2));
    expect(take('2026-11-12')).not.toEqual(take('2026-11-13'));
  });

  it('next stays in [0, 1) and is roughly uniform', () => {
    const rng = createRng('uniform');
    let sum = 0;
    for (let i = 0; i < 5000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 5000).toBeGreaterThan(0.45);
    expect(sum / 5000).toBeLessThan(0.55);
  });

  it('next works when passed around on its own', () => {
    const { next } = createRng(7);
    expect(typeof next()).toBe('number');
  });

  it('between covers both ends and nothing outside', () => {
    const rng = createRng('range');
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(rng.between(3, 6));
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
    expect(rng.between(5, 5)).toBe(5);
  });

  it('pick returns items from the list', () => {
    const rng = createRng('pick');
    const list = ['a', 'b', 'c'] as const;
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) seen.add(rng.pick(list));
    expect([...seen].sort()).toEqual(['a', 'b', 'c']);
  });

  it('shuffle returns a permutation and leaves the input alone', () => {
    const list = [1, 2, 3, 4, 5, 6, 7];
    const shuffled = createRng('shuffle').shuffle(list);
    expect(list).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect([...shuffled].sort()).toEqual(list);
    expect(createRng('shuffle').shuffle(list)).toEqual(shuffled);
  });
});
