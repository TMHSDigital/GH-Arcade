import { clearRecentUnlocks, drainRecentUnlocks, recordAssistedRun, recordRun, type Trophy } from './achievements';
import { runAssisted } from './frame';
import { requestPersistence } from './storage';

/**
 * Records a finished run: counts the play, keeps the score if it is a new best or makes the game's
 * top scores (`rank` is its place there, or 0), and returns the trophies earned during the run.
 * Leave `score` out for matches that have none (two-player versus); the play still counts but
 * cannot be a record. No Phaser here, so a game on another engine records its runs the same way.
 */
export function finishRun(gameId: string, score?: number): { isRecord: boolean; rank: number; earned: Trophy[] } {
  if (runAssisted()) return finishAssistedRun(gameId, score);
  const { isRecord, rank } = recordRun(gameId, score);
  // There is now progress worth keeping: ask the browser not to clear it (once per device).
  requestPersistence();
  return { isRecord: isRecord && score !== undefined, rank: score === undefined ? 0 : rank, earned: drainRecentUnlocks() };
}

/** The same for a run slowed by the speed assist: it counts as a play and keeps its own scores, but sets no record and earns nothing. */
export function finishAssistedRun(gameId: string, score?: number): { isRecord: false; rank: 0; earned: Trophy[] } {
  clearRecentUnlocks();
  recordAssistedRun(gameId, score);
  requestPersistence();
  return { isRecord: false, rank: 0, earned: [] };
}
