import { countsAsRecord } from '../../shared/frame';
import type { ModeName } from './config';
import { isRecord, loadJSON, savedNumber, saveJSON } from '../../shared/storage';

/**
 * Best score per mode. The arcade keeps one best score per game (shown on the hub, the menu and the
 * game-over screen); Blitz pays double for everything, so each mode also keeps its own here and the
 * in-game BEST is always one the mode being played can reach. No Phaser here.
 */

export type ModeBests = Record<ModeName, number>;

/** Listed in trophies.ts as a BEST_KEY and a SAVE_KEY, so it is reset and backed up with the other bests. */
export const MODE_BEST_KEY = 'echo:mode-best';

/** Reads a saved value, keeping only well-formed scores, so stale or hand-edited data cannot throw. */
export function parseBests(raw: unknown): ModeBests {
  const data = isRecord(raw) ? raw : {};
  return { classic: savedNumber(data.classic), blitz: savedNumber(data.blitz) };
}

/**
 * The bests after a run in `mode` scored `score`, and whether to call that a new best. Bests per
 * mode came later than the arcade's best score (`arcadeBest`), so the first one kept for a mode is
 * only called new when it beats that as well.
 */
export function withScore(bests: ModeBests, mode: ModeName, score: number, arcadeBest: number): { bests: ModeBests; isBest: boolean } {
  if (score <= bests[mode]) return { bests, isBest: false };
  return { bests: { ...bests, [mode]: score }, isBest: bests[mode] > 0 || score > arcadeBest };
}

/** The best to show for a mode: its own, or the arcade's until it has one. */
export function shownBest(bests: ModeBests, mode: ModeName, arcadeBest: number): number {
  return bests[mode] || arcadeBest;
}

export function loadBests(): ModeBests {
  return parseBests(loadJSON<unknown>(MODE_BEST_KEY, {}));
}

/** Saves the run's score if it beats the mode's best. Returns true for a new best. `arcadeBest` is the arcade's best score from before this run. */
export function recordModeScore(mode: ModeName, score: number, arcadeBest: number): boolean {
  if (!countsAsRecord()) return false;
  const before = loadBests();
  const { bests, isBest } = withScore(before, mode, score, arcadeBest);
  if (bests !== before) saveJSON(MODE_BEST_KEY, bests);
  return isBest;
}

/** The end screen's detail line: the mode (flagged when the run set its best), the round reached and any perfect rounds. */
export function runDetail(label: string, newBest: boolean, round: number, perfects: number): string {
  return `${newBest ? `NEW ${label} BEST` : label}   ROUND ${round}${perfects > 0 ? `   ${perfects} PERFECT` : ''}`;
}
