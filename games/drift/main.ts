import '../../shared/game-shell.css';
import './styles.css';
import { clearRecentUnlocks, drainRecentUnlocks, getHighScore, onUnlock, recordRun, trophiesFor } from '../../shared/achievements';
import { isTouchDevice } from '../../shared/device';
import { markRunStart, notePlayedFrame, runAssisted, setGameSpeed, simDelta } from '../../shared/frame';
import { hideLoader, showBootError } from '../../shared/loader';
import { registerOffline } from '../../shared/pwa';
import { getSettings, helpKeys, keyCodesFor, keyLabel, nextGameSpeed, onSettingsChange, updateSettings } from '../../shared/settings';
import { isMuted, setMuted, tone } from '../../shared/sfx';
import { initStorageNotice } from '../../shared/storage-notice';
import { requestPersistence } from '../../shared/storage';
import { showToast } from '../../shared/toast';
import { keepScreenAwake } from '../../shared/wake-lock';
import { upgradeById } from './content/upgrades';
import { EXTRA_CONTROLS } from './controls';
import { attachPlayerInput, createPadMenu } from './player-input';
import { createScene } from './render/scene';
import { snapCamera, syncScene } from './render/sync';
import { pickDraft } from './sim/draft';
import { resetInput } from './sim/input';
import { startLoop } from './sim/loop';
import { stepWorld } from './sim/step';
import { generateAsteroidField } from './sim/systems/asteroids';
import { createRun, type GameWorld } from './sim/world';
import type { TROPHIES } from './trophies';
import { createFeedback } from './ui/feedback';
import { createHud } from './ui/hud';
import { createPanel, type PanelItem } from './ui/panel';

const GAME = 'drift';
const ARCADE = '../../';
const { reach, addCounter } = trophiesFor<typeof TROPHIES>();

type Mode = 'menu' | 'playing' | 'paused' | 'over';

function newRun(): GameWorld {
  const ctx = createRun((Math.random() * 2 ** 32) >>> 0);
  generateAsteroidField(ctx);
  return ctx;
}

/** "2:05" */
function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function start(): void {
  const canvas = document.getElementById('stage') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud') as HTMLElement;
  const build = document.getElementById('build') as HTMLElement;
  const brake = document.getElementById('brake') as HTMLButtonElement;
  const panel = createPanel(document.getElementById('panel') as HTMLElement);

  const view = createScene(canvas);
  const controls = attachPlayerInput(canvas, brake, view);
  const padMenu = createPadMenu();
  const updateHud = createHud();

  let mode: Mode = 'menu';
  let ctx = newRun();
  let feedback = createFeedback(ctx);
  snapCamera(ctx, view);

  const pauseButton = document.createElement('button');
  pauseButton.type = 'button';
  pauseButton.className = 'game-button';
  pauseButton.textContent = 'Pause';
  pauseButton.setAttribute('aria-label', 'Pause the game');
  pauseButton.addEventListener('click', () => pause());
  const toolbar = document.createElement('div');
  toolbar.className = 'game-toolbar';
  toolbar.append(pauseButton);
  document.body.append(toolbar);

  const setMode = (next: Mode): void => {
    mode = next;
    const inRun = mode === 'playing' || mode === 'paused';
    hudRoot.hidden = build.hidden = !inRun;
    pauseButton.hidden = mode !== 'playing';
    brake.hidden = mode !== 'playing' || !isTouchDevice();
    brake.classList.toggle('mirrored', getSettings().touch.mirrored);
    canvas.classList.toggle('aiming', mode === 'playing');
    controls.release();
    keepScreenAwake(mode === 'playing');
  };

  const play = (): void => {
    clearRecentUnlocks();
    markRunStart();
    resetInput();
    ctx = newRun();
    feedback = createFeedback(ctx);
    snapCamera(ctx, view);
    panel.hide();
    setMode('playing');
  };

  const arcade: PanelItem = { label: 'Arcade', href: ARCADE };

  /** The best run so far, once there is one. */
  const bestLine = (): string[] => (getHighScore(GAME) > 0 ? [`Best: ${getHighScore(GAME)} ore`] : []);

  const showMenu = (): void => {
    const steer = isTouchDevice()
      ? 'Drag on the left to thrust. Drag on the right to aim and fire.'
      : `Thrust with ${helpKeys(['up', 'left', 'down', 'right'], 'WASD or the arrow keys')}. Aim and fire with the mouse, or hold ${keyLabel('alt', true)} to fire at the nearest wreck. ${keyLabel('action', true)} brakes.`;
    panel.show({
      title: 'Drift Rig',
      lines: [steer, 'The drill cuts by itself when you match speed with a rock. Collect the ore and it buys upgrades.', ...bestLine()],
      items: [{ label: 'Undock', onSelect: play }, arcade],
    });
    setMode('menu');
  };

  const showDraft = (): void => {
    const { draft, stacks } = ctx.run;
    if (!draft) return;
    controls.release();
    tone({ freq: 520, toFreq: 880, duration: 0.18, type: 'triangle', volume: 0.07 });
    panel.show({
      title: 'Fit an upgrade',
      layout: 'cards',
      items: draft.offers.map((id, index) => {
        const upgrade = upgradeById(id);
        const fitted = stacks[id] ?? 0;
        return {
          label: upgrade?.label ?? id,
          detail: upgrade?.description,
          note: fitted > 0 ? `${index + 1}   fitted ${fitted} of ${upgrade?.maxStacks}` : String(index + 1),
          onSelect: () => {
            pickDraft(ctx, index);
            panel.hide();
            controls.release();
            reach('drift.fitted', Object.values(ctx.run.stacks).reduce((sum, count) => sum + count, 0));
          },
        };
      }),
    });
  };

  const resume = (): void => {
    panel.hide();
    setMode('playing');
    // Paused in the middle of a draft: the choice is still to be made.
    showDraft();
  };

  const soundLabel = (): string => `Sound: ${isMuted() ? 'off' : 'on'}`;
  const speedLabel = (): string => `Speed: ${Math.round(getSettings().gameSpeed * 100)}%`;

  const pause = (): void => {
    if (mode !== 'playing') return;
    setMode('paused');
    panel.show({
      title: 'Paused',
      lines: ['Below 100% speed a run sets no records.'],
      items: [
        { label: 'Resume', onSelect: resume },
        { label: 'Restart', onSelect: play },
        {
          label: soundLabel(),
          onSelect: () => {
            setMuted(!isMuted());
            return soundLabel();
          },
        },
        {
          label: speedLabel(),
          onSelect: () => {
            updateSettings({ gameSpeed: nextGameSpeed(getSettings().gameSpeed) });
            return speedLabel();
          },
        },
        arcade,
      ],
    });
  };

  const endRun = (): void => {
    const { oreLifetime: score, elapsed } = ctx.run;
    const lines = [`${score} ore in ${clock(elapsed)}`];
    // A run slowed by the speed assist sets no record and counts for nothing (shared/frame.ts).
    if (runAssisted()) {
      clearRecentUnlocks();
      lines.push('Assist run: no records');
    } else {
      const { isRecord } = recordRun(GAME, score);
      requestPersistence();
      lines.push(...(isRecord ? ['New best'] : bestLine()));
      const earned = drainRecentUnlocks();
      if (earned.length > 0) lines.push(`Trophies: ${earned.map((trophy) => trophy.title).join(', ')}`);
    }
    setMode('over');
    panel.show({ title: 'Hull lost', lines, items: [{ label: 'Play again', onSelect: play }, arcade] });
  };

  const step = (dt: number): void => {
    const before = ctx.run.oreLifetime;
    controls.read(ctx);
    stepWorld(ctx, dt);
    feedback();
    const { run } = ctx;
    if (run.oreLifetime > before) {
      addCounter('drift.total', run.oreLifetime - before);
      reach('drift.ore', run.oreLifetime);
    }
    reach('drift.time', run.elapsed / 60);
    if (run.draft) showDraft();
    if (run.over) endRun();
  };

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (keyCodesFor('mute').includes(e.keyCode)) setMuted(!isMuted());
    if (keyCodesFor('pause').includes(e.keyCode)) {
      if (mode === 'playing') pause();
      else if (mode === 'paused') resume();
    }
    if (mode !== 'playing' || !ctx.run.draft) return;
    const digit = [EXTRA_CONTROLS.pick1, EXTRA_CONTROLS.pick2, EXTRA_CONTROLS.pick3].findIndex((pick) => pick.keys.includes(e.key));
    if (digit >= 0) panel.select(digit);
  });
  // The run waits when the player looks away, or when the gamepad they were playing on drops out.
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  window.addEventListener('gamepaddisconnected', pause);

  setGameSpeed(getSettings().gameSpeed);
  onSettingsChange((s) => setGameSpeed(s.gameSpeed));

  showMenu();
  // Handy for debugging and automated tests in `npm run dev`; stripped from production builds.
  if (import.meta.env.DEV) Object.assign(window, { game: { run: () => ctx } });
  startLoop(
    (frame) => {
      const pad = padMenu();
      if (pad.mute) setMuted(!isMuted());
      if (pad.pause) {
        if (mode === 'paused') resume();
        else pause();
      } else if (panel.isOpen()) {
        if (pad.move !== 0) panel.move(pad.move);
        if (pad.select) panel.select();
      }
      if (mode !== 'playing' || ctx.run.draft) return 0;
      notePlayedFrame(frame * 1000);
      return simDelta(frame);
    },
    (dt) => {
      // One frame can hold several steps; the ones after a draft opens or the run ends are not played.
      if (mode === 'playing' && !ctx.run.draft) step(dt);
    },
    (frame) => {
      syncScene(ctx, view, frame);
      updateHud(ctx);
      view.renderer.render(view.scene, view.camera);
      hideLoader();
    },
  );
}

// Anything that fails before the first frame (no WebGL, say) replaces the loader with a message.
window.addEventListener('error', showBootError);
window.addEventListener('unhandledrejection', showBootError);
registerOffline();
onUnlock((trophy) => showToast('Trophy unlocked', trophy.title));
initStorageNotice();
start();
