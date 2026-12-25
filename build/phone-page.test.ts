import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PHONE_PAGE, phoneHtml, phonePage } from './phone-page';

const HOST = 'https://controller.plus';
const SITE = 'https://arcade.example';
const GAME = { id: 'gh-arcade-pong', name: 'Neon Pong' };

const html = phoneHtml(HOST);
const script = html.match(/<script data-host="[^"]*">([\s\S]*)<\/script>/)![1];

describe('phone.html', () => {
  it('allows its own script by hash, the pairing service, and nothing else', () => {
    const hash = createHash('sha256').update(script).digest('base64');
    expect(html.match(/Content-Security-Policy" content="([^"]*)"/)![1]).toBe(
      `default-src 'none'; script-src 'sha256-${hash}' ${HOST}; connect-src ${HOST} wss://controller.plus; base-uri 'none'; form-action 'none'`,
    );
  });

  it('is part of the build only when the site names a service', () => {
    const emitted = (host: string | null) => {
      const emitFile = vi.fn();
      (phonePage(host).generateBundle as () => void).call({ emitFile } as never);
      return emitFile.mock.calls;
    };
    expect(emitted(null)).toEqual([]);
    expect(emitted(HOST)).toEqual([[{ type: 'asset', fileName: PHONE_PAGE, source: html }]]);
  });
});

type Message = Record<string, unknown>;

/** Runs the page's script against stand-ins for the browser and the SDK. `ask` is the game asking for a room. */
function run(selfOrigin = 'null') {
  const heard = new Map<string, (e: unknown) => void>();
  const roomEvents = new Map<string, (e: unknown) => void>();
  const parent = {};
  const said: Message[] = [];
  const port = { postMessage: (m: Message) => void said.push(m), onmessage: (_e: { data: Message }): void => undefined };
  const room = {
    qrSVG: '<svg/>',
    joinCode: 'ABCDEF',
    on: (name: string, fn: (e: unknown) => void) => roomEvents.set(name, fn),
    view: vi.fn(),
    rumble: vi.fn(),
    remove: vi.fn(),
    close: vi.fn(),
  };
  const players = Object.assign(new Map<string, unknown>(), { online: true, close: vi.fn() });
  const createRoom = vi.fn(async (_options: object) => room);
  const hooks: { joined?: (p: unknown) => void } = {};
  const load = vi.fn(async (_url: string) => ({ createRoom, trackPlayers: (_room: unknown, h: object) => (Object.assign(hooks, h), players) }));
  // The browser runs it as a script of the page. Here import() is a stand-in, as nothing may be fetched.
  const names = ['document', 'self', 'parent', 'location', 'addEventListener', 'setInterval', 'clearInterval', 'load'];
  const listen = (name: string, fn: (e: unknown) => void) => heard.set(name, fn);
  new Function(...names, script.replace('import(', 'load('))(
    { currentScript: { dataset: { host: HOST } } }, { origin: selfOrigin }, parent, { origin: SITE }, listen, vi.fn(), vi.fn(), load,
  );
  const ask = async (from: object = {}) => {
    heard.get('message')!({ source: parent, origin: SITE, ports: [port], data: { game: GAME }, ...from });
    await new Promise((done) => setTimeout(done));
  };
  const tell = (data: Message) => port.onmessage({ data });
  const join = (connected = true) => {
    const p = { id: 'p1', name: 'Kim', connected, input: { axes: [0.5, -1, 0, 0], buttons: [1, 0, 0, 0.4, 0, 0, 0, 0, 0, 1] } };
    players.set(p.id, p);
    return p;
  };
  return { ask, tell, join, said, load, createRoom, room, players, hooks, happens: (name: string, e: object) => roomEvents.get(name)!(e) };
}

describe('the script of phone.html', () => {
  it('loads nothing by itself, for another site, for another window or outside a sandbox', async () => {
    const page = run();
    expect(page.load).not.toHaveBeenCalled();
    await page.ask({ origin: 'https://other.example' });
    await page.ask({ source: {} });
    await page.ask({ ports: [] });
    expect(page.load).not.toHaveBeenCalled();
    const unboxed = run(SITE);
    await unboxed.ask();
    expect(unboxed.load).not.toHaveBeenCalled();
  });

  it('opens a room for one phone and passes on its invitation, name and input', async () => {
    const page = run();
    await page.ask();
    expect(page.load.mock.calls).toEqual([[`${HOST}/sdk/src/relay-host.mjs`]]);
    expect(page.createRoom.mock.calls).toEqual([[{ game: GAME, maxPlayers: 1, relay: HOST, localControllers: false }]]);
    expect(page.said).toEqual([{ room: { qr: '<svg/>', code: 'ABCDEF' } }]);
    page.join();
    page.happens('input', {});
    expect(page.said.at(-1)).toEqual({ online: true, phone: { name: 'Kim', connected: true, x: 0.5, y: -1, buttons: 1 | (1 << 9) } });
  });

  it('sends a phone its controls, and sends them again when it comes back', async () => {
    const page = run();
    await page.ask();
    const p = page.join();
    const view = { kind: 'gamepad' };
    page.tell({ view });
    page.hooks.joined!(p);
    expect(page.room.view.mock.calls).toEqual([['p1', view], ['p1', view]]);
    page.join(false);
    page.tell({ view });
    page.tell({ rumble: {} });
    expect(page.room.view).toHaveBeenCalledTimes(2);
    expect(page.room.rumble).not.toHaveBeenCalled();
  });

  it('frees the seat of the phone that disconnects, whatever else the event claims', async () => {
    const page = run();
    await page.ask();
    page.happens('event', { playerId: 'p1', event: 'something-else', payload: {} });
    expect(page.room.remove).not.toHaveBeenCalled();
    page.happens('event', { playerId: 'p1', event: 'controller-leave', payload: { playerId: 'p2' } });
    expect(page.room.remove.mock.calls).toEqual([['p1']]);
  });

  it('says so when the service ends the room, but not while a dropped connection is being retried', async () => {
    const page = run();
    await page.ask();
    page.happens('connection', { state: 'reconnecting' });
    expect(page.said).toHaveLength(1);
    page.happens('connection', { state: 'disconnected' });
    expect(page.said.slice(1)).toEqual([{ error: 'ended' }, { closed: true }]);
    expect(page.room.close).toHaveBeenCalled();
  });

  it('passes on why no room could be opened', async () => {
    const full = run();
    full.createRoom.mockRejectedValueOnce(Object.assign(new Error('full'), { code: 'room_limit' }));
    await full.ask();
    expect(full.said[0]).toEqual({ error: 'room_limit' });
    const gone = run();
    gone.load.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await gone.ask();
    expect(gone.said[0]).toEqual({ error: 'unreachable' });
  });

  it('closes a room that was still being opened when the game gave up', async () => {
    const page = run();
    let opened: (room: typeof page.room) => void = () => undefined;
    page.createRoom.mockReturnValueOnce(new Promise((done) => (opened = done)));
    await page.ask();
    page.tell({ close: true });
    expect(page.said).toEqual([]);
    opened(page.room);
    await vi.waitFor(() => expect(page.said).toEqual([{ closed: true }]));
    expect(page.room.close).toHaveBeenCalledTimes(1);
  });
});
