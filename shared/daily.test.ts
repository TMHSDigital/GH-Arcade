import { afterEach, describe, expect, it, vi } from 'vitest';
import { modeIndex } from './modes';
import {
  arcadeDailyStreak,
  continueModes,
  dailiesPlayed,
  DAILY_KEEP,
  DAILY_MODES,
  dailyResult,
  dailyRng,
  dailyRunFor,
  dailyRunFrom,
  dailySeed,
  dailyStreak,
  diceFor,
  getDailyBest,
  getDailyHistory,
  msUntilNextDaily,
  playedDaily,
  submitDailyScore,
  takeLinkedDayPlayed,
  waitText,
} from './daily';
import { createRng, type Rng } from './rng';
import { installMemoryStorage } from './test-utils';

afterEach(() => vi.unstubAllGlobals());

describe('daily challenge', () => {
  it('dailySeed is the UTC date', () => {
    expect(dailySeed(new Date('2026-11-12T23:59:59Z'))).toBe('2026-11-12');
    expect(dailySeed(new Date('2026-11-13T00:00:00Z'))).toBe('2026-11-13');
    // Late evening in a timezone west of UTC is already the next UTC day.
    expect(dailySeed(new Date('2026-11-12T20:00:00-05:00'))).toBe('2026-11-13');
  });

  it('keeps a best score per game and day', () => {
    const storage = installMemoryStorage();
    expect(getDailyBest('stack', '2026-11-12')).toBe(0);
    expect(submitDailyScore('stack', 500, '2026-11-12')).toBe(true);
    expect(submitDailyScore('stack', 400, '2026-11-12')).toBe(false);
    expect(submitDailyScore('stack', 100, '2026-11-13')).toBe(true);
    expect(getDailyBest('stack', '2026-11-12')).toBe(500);
    expect(getDailyBest('snake', '2026-11-12')).toBe(0);
    // One record per game, not one key per day.
    expect(JSON.parse(storage.data.get('gh-arcade:stack:daily')!)).toEqual({ '2026-11-12': 500, '2026-11-13': 100 });
    expect(storage.data.size).toBe(1);
  });
});

describe('daily challenge helpers', () => {
  const first = (rng: { next: () => number }, n = 6) => Array.from({ length: n }, () => rng.next());

  it('pins the first four daily values for replay compatibility', () => {
    // This sequence is part of the daily game format, not just a repeatability check.
    expect(first(dailyRng('stack', '2026-11-13'), 4)).toEqual(
      [2921204864, 3932423707, 3922950057, 1476792515].map((n) => n / 2 ** 32),
    );
  });

  it('offers a normal game and a daily one from the menu', () => {
    expect(DAILY_MODES.map((m) => m.label)).toEqual(['PLAY', 'DAILY']);
    expect(DAILY_MODES[1].data).toEqual({ daily: true });
  });

  it('dailyRng repeats for the same game, day and part', () => {
    expect(first(dailyRng('hop', '2026-11-13', 'lanes:2'))).toEqual(first(dailyRng('hop', '2026-11-13', 'lanes:2')));
  });

  it('dailyRng differs by game, by day and by part', () => {
    const base = first(dailyRng('hop', '2026-11-13', 'orbs'));
    expect(first(dailyRng('runner', '2026-11-13', 'orbs'))).not.toEqual(base);
    expect(first(dailyRng('hop', '2026-11-14', 'orbs'))).not.toEqual(base);
    expect(first(dailyRng('hop', '2026-11-13', 'lanes:1'))).not.toEqual(base);
  });

  it('dailyRng without a part is seeded with "<game>:<day>", as Neon Stack always was', () => {
    expect(first(dailyRng('stack', '2026-11-13'))).toEqual(first(createRng('stack:2026-11-13')));
  });

  /** Runs `body` with the clock stopped at `iso`, so "today" cannot change between two reads. */
  const at = (iso: string, body: () => void) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(iso));
      body();
    } finally {
      vi.useRealTimers();
    }
  };

  it('dailyRunFrom gives the day and its seeded parts, or null for a normal game', () => at('2026-11-13T12:00:00Z', () => {
    expect(dailyRunFrom(undefined, 'hop')).toBeNull();
    expect(dailyRunFrom({}, 'hop')).toBeNull();
    const run = dailyRunFrom({ daily: true }, 'hop')!;
    expect(run.day).toBe('2026-11-13');
    expect(run.day).toBe(dailySeed());
    expect(run.rng().next()).toBe(dailyRng('hop', run.day).next());
    expect(run.rng('orbs').next()).toBe(dailyRng('hop', run.day, 'orbs').next());
    expect(run.rng('orbs').next()).not.toBe(run.rng('lanes:1').next());
  }));

  it('dailyRunFrom is still the same day in the last millisecond before midnight UTC', () => at('2026-11-13T23:59:59.999Z', () => {
    expect(dailyRunFrom({ daily: true }, 'hop')).toMatchObject({ day: '2026-11-13', past: false });
  }));

  it('reports once that a run was started from a linked day, so the menu can drop the link', () => at('2026-11-13T12:00:00Z', () => {
    takeLinkedDayPlayed();
    dailyRunFrom({ daily: true }, 'hop');
    expect(takeLinkedDayPlayed()).toBe(false);
    dailyRunFrom({ daily: true }, 'hop', '?mode=daily&day=2026-11-12');
    expect(takeLinkedDayPlayed()).toBe(true);
    expect(takeLinkedDayPlayed()).toBe(false);
  }));

  it('dailyRunFrom plays an earlier day named by the page address as a replay', () => at('2026-11-13T12:00:00Z', () => {
    const today = dailySeed();
    const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const linked = dailyRunFrom({ daily: true }, 'hop', `?mode=daily&day=${yesterday}`)!;
    expect(linked).toMatchObject({ day: yesterday, past: true });
    expect(linked.rng().next()).toBe(dailyRng('hop', yesterday).next());
    // A link to today, to a day that cannot be played, or no link at all is today's challenge.
    expect(dailyRunFrom({ daily: true }, 'hop', `?day=${today}`)).toMatchObject({ day: today, past: false });
    expect(dailyRunFrom({ daily: true }, 'hop', '?day=2020-01-01')).toMatchObject({ day: today, past: false });
    expect(dailyRunFrom({ daily: true }, 'hop')).toMatchObject({ day: today, past: false });
    // The address alone does not start a daily.
    expect(dailyRunFrom({}, 'hop', `?day=${yesterday}`)).toBeNull();
  }));

  it('diceFor rolls the same sequence for the same daily, part by part', () => {
    const run = dailyRunFrom({ daily: true }, 'astro')!;
    const one = diceFor(run);
    const two = diceFor(run);
    const rolls = (dice: ReturnType<typeof diceFor>) => [dice('wave:1').between(0, 800), dice('ufo').float(0, 1), dice('wave:1').between(0, 800), dice('ufo').chance(0.5), dice('wave:2').pick(['a', 'b', 'c'])];
    expect(rolls(one)).toEqual(rolls(two));
    // A part carries on from call to call instead of starting over.
    const part = diceFor(run)('wave:1');
    const first = part.next();
    expect(part.next()).not.toBe(first);
    // Using one part more does not shift another.
    const busy = diceFor(run);
    for (let i = 0; i < 20; i++) busy('ufo').next();
    expect(busy('wave:1').between(0, 800)).toBe(diceFor(run)('wave:1').between(0, 800));
  });

  it('diceFor draws the very numbers of dailyRng, so moving a game to it changes no challenge', () => {
    const rolls = (rng: Rng) => [rng.next(), rng.between(1, 99), rng.pick(['a', 'b', 'c', 'd']), rng.shuffle([1, 2, 3, 4, 5]), rng.next()];
    for (const day of ['2026-11-13', '2026-12-28', '2027-02-28']) {
      const dice = diceFor(dailyRunFor('guard', day));
      expect(rolls(dice('wave:3'))).toEqual(rolls(dailyRng('guard', day, 'wave:3')));
      // Without a part: the seed is "<game>:<day>", as in Neon Stack, Neon Snake and Neon Runner.
      expect(rolls(dice())).toEqual(rolls(createRng(`guard:${day}`)));
    }
  });

  it('dailyRunFor makes any day but today a replay', () => {
    expect(dailyRunFor('hop', '2026-11-13', '2026-11-13')).toMatchObject({ day: '2026-11-13', past: false });
    expect(dailyRunFor('hop', '2026-11-12', '2026-11-13')).toMatchObject({ day: '2026-11-12', past: true });
  });

  it('diceFor keeps its rolls inside their ranges, seeded or not', () => {
    for (const dice of [diceFor(dailyRunFrom({ daily: true }, 'siege')), diceFor(null)]) {
      for (let i = 0; i < 200; i++) {
        const whole = dice('a').between(3, 6);
        expect(Number.isInteger(whole) && whole >= 3 && whole <= 6).toBe(true);
        const float = dice('b').float(0.6, 1.3);
        expect(float >= 0.6 && float < 1.3).toBe(true);
        expect([50, 100, 150]).toContain(dice('c').pick([50, 100, 150]));
      }
      expect(dice('d').chance(0)).toBe(false);
      expect(dice('d').chance(1)).toBe(true);
    }
  });

  it('diceFor covers all four integer values in a fixed daily', () => at('2026-11-13T12:00:00Z', () => {
    const die = diceFor(dailyRunFrom({ daily: true }, 'stack'))('range');
    const rolls = Array.from({ length: 200 }, () => die.between(3, 6));
    expect([...new Set(rolls)].sort()).toEqual([3, 4, 5, 6]);
  }));

  it('diceFor covers all four integer values in a normal game without a random test outcome', () => {
    let i = 0;
    const random = vi.spyOn(Math, 'random').mockImplementation(() => (i++ % 4) / 4);
    try {
      const die = diceFor(null)('range');
      const rolls = Array.from({ length: 200 }, () => die.between(3, 6));
      expect([...new Set(rolls)].sort()).toEqual([3, 4, 5, 6]);
    } finally {
      random.mockRestore();
    }
  });

  it('dailyResult records the score and words the game-over line', () => {
    installMemoryStorage();
    expect(dailyResult('hop', 1200, '2026-11-13')).toBe('DAILY 2026-11-13   NEW BEST TODAY');
    expect(getDailyBest('hop', '2026-11-13')).toBe(1200);
    expect(dailyResult('hop', 900, '2026-11-13')).toBe(`DAILY 2026-11-13   TODAY'S BEST ${(1200).toLocaleString()}`);
    expect(getDailyBest('hop', '2026-11-13')).toBe(1200);
  });
});

describe('daily history', () => {
  it('lists the best for each day played', () => {
    installMemoryStorage();
    submitDailyScore('hop', 300, '2026-11-10');
    submitDailyScore('hop', 500, '2026-11-12');
    submitDailyScore('hop', 200, '2026-11-12');
    expect(getDailyHistory('hop')).toEqual({ '2026-11-10': 300, '2026-11-12': 500 });
    expect(getDailyHistory('runner')).toEqual({});
  });

  it('is empty, and scores are not records, when storage is unavailable', () => {
    expect(getDailyHistory('hop')).toEqual({});
    expect(getDailyBest('hop', '2026-11-12')).toBe(0);
  });

  it('folds daily bests saved one key per day into the record and removes the old keys', () => {
    const storage = installMemoryStorage({
      'gh-arcade:stack:daily:2026-11-11': '900',
      'gh-arcade:stack:daily:2026-11-12': '400',
      'gh-arcade:stack:daily': JSON.stringify({ '2026-11-12': 700, '2026-11-13': 50 }),
      'gh-arcade:hop:daily:2026-11-12': '33',
    });
    expect(getDailyHistory('stack')).toEqual({ '2026-11-11': 900, '2026-11-12': 700, '2026-11-13': 50 });
    expect([...storage.data.keys()].sort()).toEqual(['gh-arcade:hop:daily:2026-11-12', 'gh-arcade:stack:daily']);
    expect(getDailyBest('hop', '2026-11-12')).toBe(33);
    expect([...storage.data.keys()].sort()).toEqual(['gh-arcade:hop:daily', 'gh-arcade:stack:daily']);
  });

  it('scans storage once across repeated daily history reads for multiple games', () => {
    const storage = installMemoryStorage({
      'gh-arcade:stack:daily:2026-11-11': '900',
      'gh-arcade:hop:daily:2026-11-12': '33',
      'gh-arcade:snake:daily': JSON.stringify({ '2026-11-13': 50 }),
      'unrelated:key': '1',
    });
    const keySpy = vi.spyOn(storage, 'key');
    const totalKeys = storage.length;
    expect(getDailyHistory('stack')).toEqual({ '2026-11-11': 900 });
    expect(getDailyHistory('stack')).toEqual({ '2026-11-11': 900 });
    expect(getDailyBest('hop', '2026-11-12')).toBe(33);
    expect(playedDaily('snake', '2026-11-13')).toBe(true);
    expect(getDailyHistory('runner')).toEqual({});
    expect(dailyStreak('stack', '2026-11-11')).toBe(1);
    expect(arcadeDailyStreak(['stack', 'hop', 'snake'], '2026-11-13')).toBe(3);
    expect(keySpy).toHaveBeenCalledTimes(totalKeys);
  });

  it('ignores malformed saved entries', () => {
    installMemoryStorage({ 'gh-arcade:hop:daily': JSON.stringify({ '2026-11-12': 'lots', tomorrow: 5, '2026-11-13': -2, '2026-11-14': 80 }) });
    expect(getDailyHistory('hop')).toEqual({ '2026-11-14': 80 });
    installMemoryStorage({ 'gh-arcade:hop:daily': '[1,2]' });
    expect(getDailyHistory('hop')).toEqual({});
  });

  it('keeps only the newest days', () => {
    installMemoryStorage();
    const start = Date.parse('2026-01-01T00:00:00Z');
    const days = Array.from({ length: DAILY_KEEP + 5 }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
    for (const day of days) submitDailyScore('hop', 10, day);
    const kept = Object.keys(getDailyHistory('hop')).sort();
    expect(kept).toHaveLength(DAILY_KEEP);
    expect(kept[0]).toBe(days[5]);
    expect(kept.at(-1)).toBe(days.at(-1));
  });
});

describe('msUntilNextDaily', () => {
  it('counts down to the next midnight UTC', () => {
    expect(msUntilNextDaily(Date.parse('2026-11-14T18:48:00Z'))).toBe((5 * 60 + 12) * 60_000);
    expect(msUntilNextDaily(Date.parse('2026-11-14T23:59:59.000Z'))).toBe(1000);
  });

  it('is a whole day at midnight itself, when the new challenge has just started', () => {
    expect(msUntilNextDaily(Date.parse('2026-11-15T00:00:00Z'))).toBe(86_400_000);
    expect(msUntilNextDaily(Date.parse('2026-11-15T00:00:00.001Z'))).toBe(86_400_000 - 1);
  });

  it('lands on the moment dailySeed changes', () => {
    const now = Date.parse('2026-11-14T23:30:00Z');
    const flip = now + msUntilNextDaily(now);
    expect(dailySeed(new Date(flip - 1))).toBe('2026-11-14');
    expect(dailySeed(new Date(flip))).toBe('2026-11-15');
  });
});

describe('waitText', () => {
  it('gives hours and minutes, or just minutes inside the last hour', () => {
    expect(waitText((5 * 60 + 12) * 60_000)).toBe('5h 12m');
    expect(waitText(60 * 60_000)).toBe('1h 0m');
    expect(waitText(59 * 60_000 + 59_000)).toBe('59m');
  });

  it('says "under a minute" at the very end', () => {
    expect(waitText(59_000)).toBe('under a minute');
    expect(waitText(-5)).toBe('under a minute');
  });
});

describe('dailyStreak', () => {
  const play = (...days: string[]) => days.forEach((day) => submitDailyScore('hop', 10, day));

  it('is 0 before the first daily run', () => {
    installMemoryStorage();
    expect(dailyStreak('hop', '2026-11-13')).toBe(0);
  });

  it('counts a day that was played for no points', () => {
    installMemoryStorage();
    submitDailyScore('hop', 10, '2026-11-11');
    expect(submitDailyScore('hop', 0, '2026-11-12')).toBe(false);
    submitDailyScore('hop', 10, '2026-11-13');
    expect(playedDaily('hop', '2026-11-12')).toBe(true);
    expect(getDailyBest('hop', '2026-11-12')).toBe(0);
    expect(getDailyHistory('hop')).toEqual({ '2026-11-11': 10, '2026-11-12': 0, '2026-11-13': 10 });
    expect(dailyStreak('hop', '2026-11-13')).toBe(3);
    // A later run that day still sets its best, and a 0 after it changes nothing.
    expect(submitDailyScore('hop', 40, '2026-11-12')).toBe(true);
    expect(submitDailyScore('hop', 0, '2026-11-12')).toBe(false);
    expect(getDailyBest('hop', '2026-11-12')).toBe(40);
    expect(playedDaily('hop', '2026-11-10')).toBe(false);
  });

  it('counts consecutive days ending today', () => {
    installMemoryStorage();
    play('2026-11-11', '2026-11-12', '2026-11-13');
    expect(dailyStreak('hop', '2026-11-13')).toBe(3);
  });

  it('still stands when today has not been played yet, and ends after a missed day', () => {
    installMemoryStorage();
    play('2026-11-11', '2026-11-12');
    expect(dailyStreak('hop', '2026-11-13')).toBe(2);
    expect(dailyStreak('hop', '2026-11-14')).toBe(0);
  });

  it('stops at a gap and crosses month and year ends', () => {
    installMemoryStorage();
    play('2025-12-29', '2025-12-31', '2026-01-01', '2026-02-28', '2026-03-01');
    expect(dailyStreak('hop', '2026-01-01')).toBe(2);
    expect(dailyStreak('hop', '2026-03-01')).toBe(2);
  });
});

describe('dailies across the arcade', () => {
  const GAMES = ['snake', 'hop', 'stack'];

  it('dailiesPlayed lists the games whose daily was finished that day, in the order given', () => {
    installMemoryStorage();
    submitDailyScore('stack', 10, '2026-11-13');
    submitDailyScore('snake', 0, '2026-11-13');
    submitDailyScore('hop', 10, '2026-11-12');
    expect(dailiesPlayed(GAMES, '2026-11-13')).toEqual(['snake', 'stack']);
    expect(dailiesPlayed(GAMES, '2026-11-12')).toEqual(['hop']);
    expect(dailiesPlayed(GAMES, '2026-11-11')).toEqual([]);
  });

  it('dailiesPlayed only looks at the games it is given', () => {
    installMemoryStorage();
    submitDailyScore('glide', 10, '2026-11-13');
    expect(dailiesPlayed(GAMES, '2026-11-13')).toEqual([]);
  });

  it('arcadeDailyStreak is 0 before the first daily run', () => {
    installMemoryStorage();
    expect(arcadeDailyStreak(GAMES, '2026-11-13')).toBe(0);
  });

  it('arcadeDailyStreak counts a day when any one of the games was played', () => {
    installMemoryStorage();
    submitDailyScore('snake', 10, '2026-11-11');
    submitDailyScore('hop', 10, '2026-11-12');
    submitDailyScore('stack', 0, '2026-11-13');
    expect(arcadeDailyStreak(GAMES, '2026-11-13')).toBe(3);
    // No single game has more than a day.
    expect(Math.max(...GAMES.map((game) => dailyStreak(game, '2026-11-13')))).toBe(1);
  });

  it('arcadeDailyStreak counts a day once however many games were played on it', () => {
    installMemoryStorage();
    for (const game of GAMES) submitDailyScore(game, 10, '2026-11-13');
    expect(arcadeDailyStreak(GAMES, '2026-11-13')).toBe(1);
  });

  it('arcadeDailyStreak still stands when today has not been played yet, and ends after a missed day', () => {
    installMemoryStorage();
    submitDailyScore('snake', 10, '2026-11-11');
    submitDailyScore('hop', 10, '2026-11-12');
    expect(arcadeDailyStreak(GAMES, '2026-11-13')).toBe(2);
    expect(arcadeDailyStreak(GAMES, '2026-11-14')).toBe(0);
  });
});

describe('continueModes', () => {
  const labels = (savedDay: string | null, search: string) => continueModes(savedDay, search).map((m) => m.label);
  const today = dailySeed();
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

  it('offers CONTINUE and NEW GAME for an unfinished board', () => {
    expect(labels(null, '')).toEqual(['CONTINUE', 'NEW GAME']);
    expect(labels(null, '?mode=easy')).toEqual(['CONTINUE', 'NEW GAME']);
  });

  it('adds the daily a link asks for, and the link selects it', () => {
    for (const search of ['?mode=daily', `?mode=daily&day=${yesterday}`]) {
      const modes = labels(null, search);
      expect(modes).toEqual(['CONTINUE', 'DAILY', 'NEW GAME']);
      expect(modeIndex(modes, search)).toBe(1);
    }
    expect(labels(today, `?mode=daily&day=${yesterday}`)).toContain('DAILY');
  });

  it('leaves it out when the unfinished board is that daily', () => {
    expect(labels(today, '?mode=daily')).toEqual(['CONTINUE', 'NEW GAME']);
    expect(labels(today, `?mode=daily&day=${today}`)).toEqual(['CONTINUE', 'NEW GAME']);
  });
});
