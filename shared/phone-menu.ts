import Phaser from 'phaser';
import type { ArcadeControls } from './controls';
import { OptionMenu } from './menu';
import type { PausePage } from './pause';
import { PHONE_HOST } from './phone-host';
import { phone, PHONE_ACTIONS, type PhoneProblem, type PhoneState } from './phone-link';
import { showToast } from './toast';
import { hex, MUTED_COLOR, NEON, neonText } from './ui';

/**
 * The pause menu page that lets a friend's phone play the second seat: what it says, the invitation to
 * scan, and what the phone shows while the game is played, paused or over. The connection itself is in
 * shared/phone-link.ts.
 */

/** What a game puts on the phone while its second player plays. */
export interface PhonePad {
  move: 'stick' | 'dpad';
  /** The word beside the stick or the cross, e.g. 'STEER'. */
  moves: string;
  /** The word on the action button, in a game that uses it. */
  action?: string;
}

/** The pairing service as players know it, e.g. controller.plus. */
const SERVICE = PHONE_HOST ? new URL(PHONE_HOST).host : '';

/** Ends the menu help of a game for two. Empty where the site does not offer phones. */
export const PHONE_HELP = PHONE_HOST ? '    P2 on a phone: see Pause' : '';

const PROBLEMS: Record<PhoneProblem, string> = {
  offline: 'THIS DEVICE IS OFFLINE',
  busy: 'TOO MANY PHONE GAMES ON THIS NETWORK',
  ended: 'THE PHONE SESSION HAS ENDED',
  unreachable: `NO ANSWER FROM ${SERVICE.toUpperCase()}`,
};

/** The size of the white card the QR is on, and of the margin a scanner needs around it. */
const CARD = 190;
const MARGIN = 14;

const seat = () => ({ playerLabel: 'PLAYER 2', playerColor: hex(NEON.pink) });

/** The view for a pad, with the controls it names and no others. `start` is what Start does at the moment, if anything. */
const padView = (pad: PhonePad, start?: string) => ({
  kind: 'gamepad',
  layout: 'compact',
  move: pad.move,
  ...(pad.action ? { buttons: [{ id: 'face.south', label: pad.action }] } : { parts: { left: pad.move, right: 'none', shoulders: 'none' } }),
  // The key itself always reads START, so the little screen on the pad says what it does.
  ...(start && { start: true, hint: `START: ${start}` }),
  captions: { [pad.move === 'stick' ? 'stick.left' : 'dpad']: pad.moves, ...(start && { 'menu.start': start }) },
  ...seat(),
});

const MENU_PAD: PhonePad = { move: 'dpad', moves: 'CHOOSE', action: 'OK' };

/** Gives the phone what the options after a match need. */
export function phoneChooses(): void {
  if (PHONE_HOST) phone.show(padView(MENU_PAD));
}

/**
 * Connects the second player's controls to the phone and returns the page for that game's PauseController.
 * In a solo game, and where the site does not offer phones (shared/phone-host.ts), it returns nothing and
 * changes nothing.
 */
export function phonePage(scene: Phaser.Scene, controls: ArcadeControls | undefined, gameId: string, pad: PhonePad): PausePage | undefined {
  if (!PHONE_HOST) return undefined;
  if (!controls) {
    // No second seat here, so a phone from an earlier match is let go.
    phone.end();
    return undefined;
  }
  for (const action of PHONE_ACTIONS) controls.addVirtual(action, () => phone.isDown(action));
  controls.setStick(() => phone.stick);
  controls.onRumble = (strength, ms) => phone.rumble(strength, ms);
  return { label: 'PHONE FOR P2', create: (everyone, pause) => new PhoneMenu(scene, everyone, pause, gameId, pad) };
}

/** One state of the page: a headline of its own, a few words, and the two options under them. */
interface Page {
  lead: string;
  body?: string;
  options: [[string, () => void], [string, () => void]];
}

/** The state last seen, kept between scenes so that a new round does not announce the phone again. */
let seen: PhoneState = 'off';

class PhoneMenu {
  readonly objects: Phaser.GameObjects.GameObject[];
  private readonly title = document.title.split(' · ')[0];
  private readonly lead: Phaser.GameObjects.Text;
  private readonly body: Phaser.GameObjects.Text;
  private readonly code: Phaser.GameObjects.Text;
  private readonly card: Phaser.GameObjects.Image;
  private readonly menu: OptionMenu;
  private shown = false;
  /** The invitation that is on the card. */
  private drawn = '';

  constructor(
    private readonly scene: Phaser.Scene,
    everyone: ArcadeControls<string>[],
    private readonly pause: Parameters<PausePage['create']>[1],
    private readonly gameId: string,
    private readonly pad: PhonePad,
  ) {
    const { width, height } = scene.scale.gameSize;
    const x = width / 2;
    const y = height / 2;
    this.lead = neonText(scene, x, y - 96, '', 13, NEON.pink);
    this.body = scene.add
      .text(x, y + 18, '', { fontFamily: 'system-ui, sans-serif', fontSize: '15px', color: MUTED_COLOR, align: 'center', lineSpacing: 6 })
      .setOrigin(0.5);
    if (!scene.textures.exists('phone-invite')) scene.textures.createCanvas('phone-invite', CARD, CARD);
    this.card = scene.add.image(x, y + 20, 'phone-invite');
    this.code = neonText(scene, x, y + 134, '', 10, NEON.white);
    // Labels are filled in by refresh().
    this.menu = new OptionMenu(scene, everyone, {
      x,
      y: y + 190,
      layout: 'column',
      spacing: 38,
      depth: 1001,
      enabled: false,
      items: [0, 1].map((i) => ({ label: '', onSelect: () => this.page().options[i][1]() })),
    });
    this.objects = [this.lead, this.body, this.card, this.code, ...this.menu.objects];
    this.show(false);

    const onUpdate = () => this.update();
    const onPostUpdate = () => phone.endFrame();
    scene.events.on(Phaser.Scenes.Events.UPDATE, onUpdate);
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, onPostUpdate);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      scene.events.off(Phaser.Scenes.Events.UPDATE, onUpdate);
      scene.events.off(Phaser.Scenes.Events.POST_UPDATE, onPostUpdate);
      phone.show({ kind: 'waiting', title: this.title.toUpperCase(), text: 'Waiting for the next game for two', ...seat() });
    });
  }

  /** The pause menu calls this whenever it opens, changes page or closes, so the phone's pad follows it from here too. */
  show(on: boolean): void {
    this.shown = on;
    for (const text of [this.lead, this.body, this.code]) text.setVisible(on);
    this.menu.setVisible(on);
    this.menu.setEnabled(on);
    this.refresh();
    phone.show(this.scene.time.paused ? padView(MENU_PAD, 'RESUME') : padView(this.pad, 'PAUSE'));
  }

  private update(): void {
    // Like a gamepad that drops out: nobody is steering any more, so the game stops here, as soon as it can be paused.
    if (phone.lost && this.pause.open()) phone.lost = false;
    if (phone.state !== seen && phone.state === 'playing' && !this.shown) showToast(seen === 'away' ? 'Phone is back' : 'Phone connected', `${phone.name} is player 2`);
    seen = phone.state;
    this.refresh();
  }

  private refresh(): void {
    this.card.setVisible(this.shown && phone.state === 'waiting' && this.drawn === phone.qr);
    if (!this.shown) return;
    const { lead, body = '', options } = this.page();
    // Every state has a headline of its own, so nothing else has changed either.
    if (lead === this.lead.text) return;
    this.lead.setText(lead);
    this.body.setText(body);
    this.code.setText(phone.state === 'waiting' && phone.code ? `NO CAMERA? ENTER CODE ${phone.code} AT ${SERVICE.toUpperCase()}` : '');
    options.forEach(([label], i) => this.menu.setLabel(i, label));
    if (phone.state === 'waiting') this.drawInvite(phone.qr);
  }

  private page(): Page {
    const connect = () => phone.connect({ id: `gh-arcade-${this.gameId}`, name: this.title });
    const { back, resume } = this.pause;
    const { end } = phone;
    const name = phone.name.toUpperCase();
    switch (phone.state) {
      case 'off':
        return {
          lead: 'A FRIEND CAN PLAY P2 ON THEIR PHONE',
          body:
            `${SERVICE}, an outside service, pairs the phone. CONNECT loads its\n` +
            'code, kept apart from the arcade, and opens a room there. The service sees\n' +
            "your network address, this game's name and your friend's name, and may pass\n" +
            'on their button presses. Its page on the phone also sends it usage counts.\n' +
            'For a direct link, the phone and a server the service names see your address too.\n' +
            'Nothing is loaded or sent until you choose CONNECT.',
          options: [['CONNECT', connect], ['BACK', back]],
        };
      case 'connecting':
        // BACK takes the place of CONNECT, so that pressing it twice does not cancel.
        return { lead: `CONNECTING TO ${SERVICE.toUpperCase()}`, options: [['BACK', back], ['CANCEL', end]] };
      case 'waiting':
        return { lead: 'SCAN WITH A PHONE TO PLAY P2', options: [['BACK', back], ['END PHONE PLAY', end]] };
      case 'playing':
        return { lead: `${name} IS PLAYER 2`, body: 'The phone is connected.\nKeys and a second gamepad still work too.', options: [['RESUME', resume], ['END PHONE PLAY', end]] };
      case 'away':
        return phone.online
          ? { lead: `${name} DROPPED OUT`, body: 'The seat is kept for a few minutes.\nThe same page on the phone takes it back by itself.', options: [['BACK', back], ['END PHONE PLAY', end]] }
          : { lead: 'CONNECTION LOST', body: `Trying to reach ${SERVICE} again.`, options: [['BACK', back], ['END PHONE PLAY', end]] };
      case 'failed':
        return { lead: PROBLEMS[phone.problem], body: 'Keys and gamepads work as always.', options: [['TRY AGAIN', connect], ['BACK', back]] };
    }
  }

  /** Puts the invitation on its card. The service's SVG is only ever decoded as a picture, never made part of the page. */
  private drawInvite(svg: string): void {
    const qr = new Image();
    qr.onload = () => {
      const texture = this.card.texture as Phaser.Textures.CanvasTexture;
      texture.context.fillStyle = '#ffffff';
      texture.context.fillRect(0, 0, CARD, CARD);
      texture.context.drawImage(qr, MARGIN, MARGIN, CARD - 2 * MARGIN, CARD - 2 * MARGIN);
      texture.refresh();
      this.drawn = svg;
    };
    qr.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
}
