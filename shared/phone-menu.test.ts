import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import type { ArcadeControls } from './controls';
import type { MenuItem } from './menu';
import type { PhonePad } from './phone-menu';
import { FakeEmitter, FakeGameObject } from './test-utils';

vi.mock('phaser', async () => (await import('./test-utils')).phaserMock());
vi.mock('./toast', () => ({ showToast: vi.fn() }));
vi.mock('./ui', async () => {
  const { FakeGameObject: Fake } = await import('./test-utils');
  return { hex: () => '#ff2e97', MUTED_COLOR: '', NEON: {}, neonText: (_scene: unknown, x: number, y: number) => new Fake(x, y) };
});
// A menu that draws nothing, so a test can read its labels and pick an option.
const menu = { labels: ['', ''], items: [] as MenuItem[] };
vi.mock('./menu', () => ({
  OptionMenu: class {
    objects = [];
    constructor(_scene: unknown, _controls: unknown, opts: { items: MenuItem[] }) {
      menu.items = opts.items;
    }
    setVisible(): void {}
    setEnabled(): void {}
    setLabel(i: number, label: string): void {
      menu.labels[i] = label;
    }
  },
}));

const PONG: PhonePad = { move: 'stick', moves: 'PADDLE' };
const SIEGE: PhonePad = { move: 'stick', moves: 'MOVE', action: 'FIRE' };

/** The addresses of the pictures the page has asked for. */
const pictures: string[] = [];
beforeEach(() => {
  pictures.length = 0;
  vi.stubGlobal('document', { title: 'Neon Pong · GH Arcade' });
  vi.stubGlobal('Image', class { set src(url: string) { pictures.push(url); } });
});
afterEach(() => void vi.unstubAllGlobals());

/** Loads the module for a site with the given pairing service, with the connection's own work switched off. */
async function setup(host: string | null = 'https://controller.plus') {
  vi.resetModules();
  vi.doMock('./phone-host', () => ({ PHONE_HOST: host }));
  const { phone } = await import('./phone-link');
  const calls = {
    show: vi.spyOn(phone, 'show').mockReturnValue(undefined),
    connect: vi.spyOn(phone, 'connect').mockReturnValue(undefined),
    end: vi.spyOn(phone, 'end').mockReturnValue(undefined),
  };
  const events = new FakeEmitter();
  const time = { paused: false };
  const texts: FakeGameObject[] = [];
  const scene = {
    events,
    time,
    scale: { gameSize: { width: 800, height: 600 } },
    textures: { exists: () => true },
    add: { text: () => (texts.push(new FakeGameObject()), texts.at(-1)), image: () => new FakeGameObject() },
  } as unknown as Phaser.Scene;
  const controls = { addVirtual: vi.fn(), setStick: vi.fn() };
  const pause = { open: vi.fn(() => true), back: vi.fn(), resume: vi.fn() };
  const module = await import('./phone-menu');
  const page = (seat: object | undefined, pad = PONG) => module.phonePage(scene, seat as ArcadeControls | undefined, 'pong', pad);
  return { ...module, phone, calls, events, time, texts, controls, pause, page };
}

describe('phonePage', () => {
  it('changes nothing on a site without a pairing service', async () => {
    const { page, controls, calls, phoneChooses, PHONE_HELP } = await setup(null);
    expect(page(controls)).toBeUndefined();
    phoneChooses();
    expect(PHONE_HELP).toBe('');
    expect(controls.addVirtual).not.toHaveBeenCalled();
    expect(calls.show).not.toHaveBeenCalled();
  });

  it('has nothing for a solo game, which lets a phone from an earlier match go', async () => {
    const { page, calls } = await setup();
    expect(page(undefined)).toBeUndefined();
    expect(calls.end).toHaveBeenCalledTimes(1);
  });

  it('adds the phone to the controls of the second seat', async () => {
    const { page, controls, phone } = await setup();
    expect(page(controls)!.label).toBe('PHONE FOR P2');
    phone.stick = { x: 0, y: 1 };
    expect(controls.setStick.mock.calls[0][0]()).toEqual({ x: 0, y: 1 });
    const held = vi.spyOn(phone, 'isDown').mockImplementation((action) => action === 'pause');
    expect(controls.addVirtual.mock.calls.filter(([, down]) => down()).map(([action]) => action)).toEqual(['pause']);
    expect(held).toHaveBeenCalledTimes(6);
  });
});

describe('the phone page of the pause menu', () => {
  it('names the service and what it learns, and asks for nothing until CONNECT', async () => {
    const { page, controls, pause, calls, texts } = await setup();
    page(controls)!.create([], pause).show(true);
    expect(texts[0].text).toContain('controller.plus, an outside service');
    expect(texts[0].text).toContain('Nothing is loaded or sent until you choose CONNECT.');
    expect(menu.labels).toEqual(['CONNECT', 'BACK']);
    expect(calls.connect).not.toHaveBeenCalled();
    menu.items[0].onSelect();
    expect(calls.connect.mock.calls).toEqual([[{ id: 'gh-arcade-pong', name: 'Neon Pong' }]]);
  });

  it('follows the connection, with a way out in every state', async () => {
    const { page, controls, pause, phone, events } = await setup();
    page(controls)!.create([], pause).show(true);
    phone.name = 'Kim';
    phone.qr = '<svg onload="x"/>';
    const seen = (['connecting', 'waiting', 'playing', 'away', 'failed'] as const).map((state) => {
      phone.state = state;
      events.emit('update');
      return [...menu.labels];
    });
    expect(seen).toEqual([['BACK', 'CANCEL'], ['BACK', 'END PHONE PLAY'], ['RESUME', 'END PHONE PLAY'], ['BACK', 'END PHONE PLAY'], ['TRY AGAIN', 'BACK']]);
    // The service's SVG is only ever a picture, and drawn once.
    expect(pictures).toEqual(['data:image/svg+xml;charset=utf-8,%3Csvg%20onload%3D%22x%22%2F%3E']);
  });

  it('gives the phone the controls of the game, and those of the menu while it is paused', async () => {
    const { page, controls, pause, calls, time, phoneChooses, events } = await setup();
    const shown = page(controls)!.create([], pause);
    const last = () => calls.show.mock.lastCall![0];
    expect(last()).toMatchObject({ move: 'stick', parts: { left: 'stick', right: 'none' }, start: true, hint: 'START: PAUSE' });
    expect(last()).not.toHaveProperty('buttons');
    time.paused = true;
    shown.show(true);
    expect(last()).toMatchObject({ move: 'dpad', buttons: [{ id: 'face.south', label: 'OK' }], hint: 'START: RESUME' });
    phoneChooses();
    expect(last()).not.toHaveProperty('start');
    events.emit('shutdown');
    expect(last()).toMatchObject({ kind: 'waiting' });
    time.paused = false;
    page(controls, SIEGE)!.create([], pause);
    expect(last()).toMatchObject({ buttons: [{ id: 'face.south', label: 'FIRE' }] });
  });

  it('pauses the game when the phone is gone, as soon as it can be paused', async () => {
    const { page, controls, pause, phone, events } = await setup();
    page(controls)!.create([], pause);
    events.emit('update');
    expect(pause.open).not.toHaveBeenCalled();
    phone.lost = true;
    pause.open.mockReturnValueOnce(false);
    events.emit('update');
    events.emit('update');
    events.emit('update');
    expect(pause.open).toHaveBeenCalledTimes(2);
  });
});
