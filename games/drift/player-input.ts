import * as THREE from 'three';
import { PAD } from '../../shared/gamepad';
import { getSettings, keyCodesFor, padButtonFor, type RebindableAction } from '../../shared/settings';
import { EXTRA_CONTROLS } from './controls';
import type { Renderable } from './render/scene';
import { nearestEnemy } from './sim/aim';
import { input } from './sim/input';
import { Position, type GameWorld } from './sim/world';

/** Stick travel ignored around the centre. */
const DEAD_ZONE = 0.2;
/** How far the aim stick must be pushed before the gun fires. */
const FIRE_ZONE = 0.4;
/** Finger travel, in CSS pixels, for a full push of an on-screen stick at the default size. */
const TOUCH_THROW = 56;

interface Stick {
  id: number;
  x0: number;
  y0: number;
  x: number;
  y: number;
}

/** The first connected gamepad, if any. */
export function activePad(): Gamepad | null {
  return navigator.getGamepads?.().find((pad) => pad?.connected) ?? null;
}

/** A stick's push from its centre: 0 inside the dead zone, 1 at full throw. */
export function stickPush(x: number, y: number): { x: number; y: number; amount: number } {
  const amount = Math.hypot(x, y);
  if (amount < DEAD_ZONE) return { x: 0, y: 0, amount: 0 };
  const scale = Math.min(1, amount) / amount;
  return { x: x * scale, y: y * scale, amount: Math.min(1, amount) };
}

/**
 * Turns keyboard, mouse, touch and gamepad into the one `input` object the simulation reads. Keys and
 * buttons come from the arcade settings. The gun follows whatever was used last to point: the mouse,
 * a stick, or, for a player on the keyboard alone, the nearest enemy.
 */
export function attachPlayerInput(canvas: HTMLCanvasElement, brakeButton: HTMLButtonElement, view: Renderable): { read: (ctx: GameWorld) => void; release: () => void } {
  const held = new Set<number>();
  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const hit = new THREE.Vector3();
  let mouseAims = false;
  let mouseFires = false;
  let move: Stick | null = null;
  let aim: Stick | null = null;
  let touchBrake = false;

  const down = (action: RebindableAction): boolean => keyCodesFor(action).some((code) => held.has(code));

  window.addEventListener('keydown', (e) => {
    held.add(e.keyCode);
    if (keyCodesFor('alt').includes(e.keyCode)) mouseAims = false;
  });
  window.addEventListener('keyup', (e) => held.delete(e.keyCode));

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      mouseAims = true;
      return;
    }
    for (const stick of [move, aim]) {
      if (stick?.id !== e.pointerId) continue;
      stick.x = e.clientX;
      stick.y = e.clientY;
    }
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') {
      if (e.button === 0) mouseFires = true;
      return;
    }
    const stick: Stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
    const left = e.clientX < window.innerWidth / 2;
    if (left !== getSettings().touch.mirrored) move ??= stick;
    else aim ??= stick;
    mouseAims = false;
  });
  const lift = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') mouseFires = false;
    if (move?.id === e.pointerId) move = null;
    if (aim?.id === e.pointerId) aim = null;
  };
  window.addEventListener('pointerup', lift);
  window.addEventListener('pointercancel', lift);

  brakeButton.addEventListener('pointerdown', () => {
    touchBrake = true;
    if (getSettings().touch.haptics) navigator.vibrate?.(10);
  });
  for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) brakeButton.addEventListener(end, () => (touchBrake = false));

  const touchPush = (stick: Stick | null): ReturnType<typeof stickPush> => {
    const reach = TOUCH_THROW * getSettings().touch.scale;
    return stick ? stickPush((stick.x - stick.x0) / reach, (stick.y - stick.y0) / reach) : stickPush(0, 0);
  };

  const read = (ctx: GameWorld): void => {
    const pad = activePad();
    const pressed = (button: number): boolean => pad?.buttons[button]?.pressed ?? false;

    // Thrust: digital directions first, then a stick, which can also push gently.
    let x = Number(down('right') || pressed(padButtonFor('right'))) - Number(down('left') || pressed(padButtonFor('left')));
    let z = Number(down('down') || pressed(padButtonFor('down'))) - Number(down('up') || pressed(padButtonFor('up')));
    const length = Math.hypot(x, z);
    if (length > 0) {
      x /= length;
      z /= length;
    } else {
      const touch = touchPush(move);
      const push = touch.amount > 0 ? touch : stickPush(pad?.axes[0] ?? 0, pad?.axes[1] ?? 0);
      x = push.x;
      z = push.y;
    }
    input.thrustX = x;
    input.thrustZ = z;
    input.braking = touchBrake || down('action') || pressed(padButtonFor('action'));

    const px = Position.x[ctx.player];
    const pz = Position.z[ctx.player];
    const aimTouch = touchPush(aim);
    const push = aimTouch.amount > 0 ? aimTouch : stickPush(pad?.axes[2] ?? 0, pad?.axes[3] ?? 0);
    const trigger = EXTRA_CONTROLS.fire.buttons.some(pressed);
    const fireKey = down('alt') || pressed(padButtonFor('alt'));
    if (push.amount > 0) {
      mouseAims = false;
      input.aimX = px + push.x * 20;
      input.aimZ = pz + push.y * 20;
    } else if (mouseAims) {
      ray.setFromCamera(pointer, view.camera);
      if (ray.ray.intersectPlane(view.playPlane, hit)) {
        input.aimX = hit.x;
        input.aimZ = hit.z;
      }
    } else {
      const target = trigger || fireKey ? nearestEnemy(ctx) : null;
      if (target) {
        input.aimX = target.x;
        input.aimZ = target.z;
      } else if (x !== 0 || z !== 0) {
        input.aimX = px + x * 20;
        input.aimZ = pz + z * 20;
      }
    }
    input.firing = mouseFires || trigger || fireKey || push.amount > FIRE_ZONE;
  };

  /** Lets go of everything, so a key held into a pause is not still held after it. */
  const release = (): void => {
    held.clear();
    mouseFires = touchBrake = false;
    move = aim = null;
    input.firing = input.braking = false;
    input.thrustX = input.thrustZ = 0;
  };

  return { read, release };
}

/** The gamepad buttons that walk through a panel, read as presses rather than holds. */
export function createPadMenu(): () => { move: number; select: boolean; pause: boolean; mute: boolean } {
  let last = { back: false, forward: false, select: false, pause: false, mute: false };
  return () => {
    const pad = activePad();
    const pressed = (button: number): boolean => pad?.buttons[button]?.pressed ?? false;
    const [x, y] = [pad?.axes[0] ?? 0, pad?.axes[1] ?? 0];
    const now = {
      back: pressed(PAD.up) || pressed(PAD.left) || x < -0.5 || y < -0.5,
      forward: pressed(PAD.down) || pressed(PAD.right) || x > 0.5 || y > 0.5,
      select: pressed(PAD.a),
      pause: pressed(padButtonFor('pause')),
      mute: pressed(padButtonFor('mute')),
    };
    const fresh = (name: keyof typeof now): boolean => now[name] && !last[name];
    const out = { move: Number(fresh('forward')) - Number(fresh('back')), select: fresh('select'), pause: fresh('pause'), mute: fresh('mute') };
    last = now;
    return out;
  };
}
