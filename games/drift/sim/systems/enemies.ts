import { query } from 'bitecs';
import {
  Position, Velocity, Radius, Health, Facing, Archetype, EnemyTag,
  spawn, type GameWorld,
} from '../world';
import { ARENA_RADIUS, TUNING } from '../../tuning';
import { ENEMY_TYPES } from '../../content/enemies';

export function spawnSystem(ctx: GameWorld, dt: number): void {
  const { run, rng } = ctx;
  run.spawnTimer -= dt;
  if (run.spawnTimer > 0 || run.enemyCount >= TUNING.maxEnemies) return;

  // Pressure ramps with run time. Difficulty is entirely temporal because the
  // run is the whole game; there is no meta layer to balance against.
  const ramp = 1 + run.elapsed / 90;
  run.spawnTimer = TUNING.spawnInterval / ramp;

  const unlocked = ENEMY_TYPES.filter((t) => run.elapsed >= t.unlockAt);
  const type = unlocked[Math.floor(rng() * unlocked.length)] ?? ENEMY_TYPES[0];
  const typeIndex = ENEMY_TYPES.indexOf(type);

  // Spawn on a ring outside the camera frustum but inside the arena.
  const angle = rng() * Math.PI * 2;
  const dist = ARENA_RADIUS * 0.55 + rng() * ARENA_RADIUS * 0.4;

  const eid = spawn(ctx, [Position, Velocity, Radius, Health, Facing, Archetype, EnemyTag]);
  Position.x[eid] = Math.cos(angle) * dist;
  Position.z[eid] = Math.sin(angle) * dist;
  Velocity.x[eid] = 0;
  Velocity.z[eid] = 0;
  Radius.r[eid] = type.radius;
  Health.hp[eid] = type.hp * ramp;
  Health.max[eid] = Health.hp[eid];
  Archetype.id[eid] = typeIndex;
  run.enemyCount++;
}

/**
 * Steering is intentionally sluggish: enemies also carry momentum, so the
 * player can out-manoeuvre a swarm by committing to a direction rather than
 * by out-running it.
 */
export function enemySystem(ctx: GameWorld, dt: number): void {
  const ents = query(ctx.world, [EnemyTag, Position, Velocity, Archetype]);
  const px = Position.x[ctx.player];
  const pz = Position.z[ctx.player];

  for (const eid of ents) {
    const type = ENEMY_TYPES[Archetype.id[eid]] ?? ENEMY_TYPES[0];
    const dx = px - Position.x[eid];
    const dz = pz - Position.z[eid];
    const d = Math.hypot(dx, dz) || 1;
    const desiredX = (dx / d) * TUNING.enemySpeed * type.speedMul;
    const desiredZ = (dz / d) * TUNING.enemySpeed * type.speedMul;

    const k = 1 - Math.exp(-TUNING.enemyTurnRate * dt);
    Velocity.x[eid] += (desiredX - Velocity.x[eid]) * k;
    Velocity.z[eid] += (desiredZ - Velocity.z[eid]) * k;

    Position.x[eid] += Velocity.x[eid] * dt;
    Position.z[eid] += Velocity.z[eid] * dt;
    Facing.angle[eid] = Math.atan2(dx, dz);
  }
}
