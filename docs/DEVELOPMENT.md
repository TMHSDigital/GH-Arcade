# Development guide

How GH Arcade is built, and how to add a game to it. For setup, the checks to run before a pull request and the conventions games follow, see [CONTRIBUTING.md](../CONTRIBUTING.md).

[Scripts](#scripts) · [Make a game](#make-a-game) · [The shared toolkit](#the-shared-toolkit) · [How it works](#how-it-works) · [Project layout](#project-layout) · [Design decisions](#design-decisions)

## Scripts

You need Node 22.13 or newer; CI checks 22.13 and 24.

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm run boot-check` | Start the hub and every built game in headless Chrome, to catch a page that cannot start (run `npm run build` first) |
| `npm run build` | Type-check, then production build into `dist/` (including the service worker) |
| `npm run preview` | Serve the production build locally, to test offline mode and installing |
| `npm run typecheck` | TypeScript check only |
| `npm run lint` | Lint with ESLint |
| `npm test` | Run the unit tests (Vitest) |
| `npm run new-game -- <slug> ["Title"]` | Scaffold a new game (accepts `--daily`, `--tags a,b`, `--description "..."`) |

> [!TIP]
> In dev mode the running Phaser game is exposed as `window.game`, so you can inspect scenes from the browser console, for example `game.scene.getScene('Game')`. This is removed from production builds.

## Make a game

Adding a game takes three steps, and no build config to edit.

### 1. Scaffold it

```bash
npm run new-game -- space-dodge "Space Dodge" [--daily] [--tags a,b] [--description "..."]
```

Pass `--` before flags so npm forwards them: `--daily` wires up Daily mode and adds the `daily` tag, `--tags` sets comma-separated hub filter tags (default `new`), and `--description` sets the card blurb.

This copies `games/_template/` to `games/space-dodge/`. The template is a small, playable Phaser game in the same shape as the shipped games: `config.ts`, a menu scene, a game scene and the shared game-over screen, with keyboard, touch and gamepad controls, pause, high scores and play counts already wired up. The command also adds a card for it to the hub and prints what is left to do by hand (card text, thumbnail, trophies).

### 2. Describe it

Edit the new entry in [`games/registry.json`](../games/registry.json). This is what the hub card shows. The scaffolder fills it with a placeholder description (unless you passed `--description`), a `new` tag (unless you passed `--tags`) and today's `added` date.

```jsonc
{
  "slug": "space-dodge",              // folder name and URL: /games/space-dodge/
  "title": "Space Dodge",             // card title
  "description": "Weave through...",  // card blurb
  "tags": ["arcade", "shooter"],      // hub filter chips
  "accent": "#a45bff",                // card glow color
  "controls": "Arrows / touch",       // controls hint on the card
  "thumbnail": "thumbs/space-dodge.jpg", // optional 16:9 screenshot in public/; without it the card shows a big letter
  "added": "2026-04-01"               // optional yyyy-mm-dd date (stamped by new-game); marks the game as new for a while until played
}
```

### 3. Build it

Run `npm run dev`, open `/GH-Arcade/games/space-dodge/` and start editing `scenes/GameScene.ts`. Vite picks up every `games/*/index.html` automatically, and the service worker precaches it for offline play. Push to `main` and it's live.

## The shared toolkit

Games import ready-made building blocks from [`shared/`](../shared), so a new game gets menus, controls, pause and high scores for free:

```ts
import { ArcadeControls } from '../../shared/controls';
import { PauseController } from '../../shared/pause';
import { startArcadeGame } from '../../shared/phaser-config';
import { ArcadeGameOverScene } from '../../shared/scenes';

class GameScene extends Phaser.Scene {
  create() {
    this.controls = new ArcadeControls(this);                // keyboard + gamepad + touch in one API
    this.pause = new PauseController(this, this.controls);   // P / Esc / Start, mute, auto-pause
  }
  update() {
    if (this.pause.isPaused) return;
    this.player.x += this.controls.axisX * 5;                // analog stick or arrow keys
    if (this.controls.justPressed('action')) this.jump();    // Space, Enter or gamepad A
  }
}

startArcadeGame({ scenes: [MenuScene, GameScene, ArcadeGameOverScene] });
```

**Scene keys.** The shared modules find scenes by key, exported as `SCENE` from [`shared/scenes.ts`](../shared/scenes.ts): the menu scene is `'Menu'`, the gameplay scene is `'Game'` and the shared game-over scene is `'GameOver'`. The pause menu's MAIN MENU and RESTART, the menu's start prompt and the game-over options all navigate by these keys, so keep them when you rename or add scenes. End a run with `endRun(this, { gameId, score })` from the same module; the game-over screen it starts saves the best score and records the play.

| Module | What it provides |
| --- | --- |
| [`controls.ts`](../shared/controls.ts) | `ArcadeControls`: keyboard, gamepad and on-screen touch input behind `isDown()`, `justPressed()` and `axisX`/`axisY`, with extra per-game bindings, and `rumble()` for that player's gamepad. |
| [`pause.ts`](../shared/pause.ts) | `PauseController`: pause and mute keys, a pause menu (resume, restart, settings, main menu, arcade), and auto-pause when the tab loses focus or a gamepad disconnects. |
| [`phone-menu.ts`](../shared/phone-menu.ts) | Switched off on the site: phones as controllers. While [`phone-host.ts`](../shared/phone-host.ts) names no pairing service, players see none of it and nothing is loaded from outside. |
| [`menu.ts`](../shared/menu.ts) | `OptionMenu`: a row or column of choices that works with keys, gamepad, mouse and touch. |
| [`modes.ts`](../shared/modes.ts) | What a game's address can ask for. A menu mode: `?mode=<label>` in a game's address opens its menu on that mode (`?mode=daily`, `?mode=2-players`). `buildMenu()` reads it, so games with `modes` need nothing extra. Also a past daily (`&day=`) and a score to beat (`?beat=`). |
| [`chrome.ts`](../shared/chrome.ts) | The page around the canvas: pause and fullscreen buttons, the loading indicator and the rotate hint. It also keeps the screen on during a run ([`wake-lock.ts`](../shared/wake-lock.ts)), which any game with a `PauseController` gets for free. |
| [`touch.ts`](../shared/touch.ts) | `onSwipe()` gestures, plus `VirtualStick` and `VirtualButton`. Games check `isTouchDevice()` before creating the on-screen controls. |
| [`scenes.ts`](../shared/scenes.ts) | `buildMenu()` title screens and the shared `ArcadeGameOverScene` with high-score checks and a share option ([`share.ts`](../shared/share.ts)). |
| [`turns.ts`](../shared/turns.ts) | Two-player pass-the-controller `TURNS` mode for solo games: pass `turns: true` to `buildMenu()`, read `turnFrom()` in `init(data)` and show `turnHudLines()` on the HUD; `endRun()` handles the handover and result screen. |
| [`ui.ts`](../shared/ui.ts) | Neon text, the HUD text style, banners, score popups, particle bursts and the shared color palette. `impact()` shakes the screen and rumbles the gamepads of the players it happened to; use it instead of calling the camera shake directly. |
| [`phaser-config.ts`](../shared/phaser-config.ts) | `startArcadeGame()`: fit-to-screen Phaser setup with gamepads enabled, once the pixel font has loaded. |
| [`announce.ts`](../shared/announce.ts) | Reads the menus, the pause menu and the results to screen readers. The shared menus and end screens already use it; call `announce('...')` for anything else worth saying. |
| [`boot.ts`](../shared/boot.ts), [`run-record.ts`](../shared/run-record.ts), [`share-run.ts`](../shared/share-run.ts), [`pause-events.ts`](../shared/pause-events.ts) | The parts of the shell that need no Phaser: page setup, recording a finished run, sharing it, and the events that link the page's Pause button to the game. The Phaser games get them through the modules above; a game on another engine, such as Drift Rig, uses them directly with `chrome.ts`. |
| [`stamps.ts`](../shared/stamps.ts) | `bakeTexture()` and `StampLayer`: shapes drawn many times a frame (cells, bricks, segments) as textures, which is far cheaper than drawing them again. |
| [`grid-cursor.ts`](../shared/grid-cursor.ts), [`hold-repeat.ts`](../shared/hold-repeat.ts) | `GridCursor`: the keyboard, gamepad and mouse cursor of a grid game. `HoldRepeat`: the first press moves once, holding repeats after a delay. |
| [`versus.ts`](../shared/versus.ts) | The CPU or second player setup: menu modes, CPU strengths and restart data, as in Pong, Tanks and Four. |
| [`best-times.ts`](../shared/best-times.ts) | `bestTimes()`: a saved best time per difficulty, as in Mines and Nonogram. |
| [`own-controls.ts`](../shared/own-controls.ts) | `ownControls()` and `ownHelp()`: the player's own keys and buttons for the controls only one game has, listed in that game's `controls.ts`. |
| [`saved-run.ts`](../shared/saved-run.ts) | An unfinished board kept for next time, as in Mines and Nonogram: the save itself, and how the menu and the game scene pick it up again. |
| [`palette.ts`](../shared/palette.ts) | The standard and colorblind-friendly accent colors behind `NEON`. |
| [`storage.ts`](../shared/storage.ts) | `loadJSON()` and `saveJSON()`, backed by `localStorage` that never throws. If the browser blocks saved data, every page says so once (`storage-notice.ts`). |
| [`sfx.ts`](../shared/sfx.ts) | `tone()` and `noise()`: retro sound effects synthesized with Web Audio. |
| [`achievements.ts`](../shared/achievements.ts) | Trophies, stats and best scores. Each game lists its trophies in its own `trophies.ts` and gets type-checked `unlock()`, `reach()` and `addCounter()` helpers from `trophiesFor()`; `getHighScore()` returns a game's best and `getTopScores()` its five highest. Unlocks pop up as a [toast](../shared/toast.ts). A game that saves bests of its own lists their keys as `BEST_KEYS` in `trophies.ts`, so resetting best scores clears them too. |
| [`settings.ts`](../shared/settings.ts) | Player settings (volume, reduced motion, palette, game speed, touch controls, rumble, and the keys and gamepad buttons, also per player and per game) that every game reads on start. |
| [`backup.ts`](../shared/backup.ts) | A backup of everything saved on the device, as a file or as text to copy and paste, restored or merged. Used by the hub's settings dialog. |
| [`rng.ts`](../shared/rng.ts) | `createRng(seed)`: repeatable random numbers with `between`, `pick` and `shuffle`. |
| [`daily.ts`](../shared/daily.ts) | What a daily challenge needs: `dailySeed()`, `dailyRng()`, `DAILY_MODES` for the menu (or `DAILY_MODE_LABEL` to add DAILY to a menu that already has modes), per-day best scores with history and a streak, `dailyRunFrom()` and `diceFor()` to seed a scene's random choices, and `dailyResult()` for the game-over line. Give the game the `daily` tag in `registry.json` so the hub shows today's result. |
| [`frame.ts`](../shared/frame.ts) | `frameSeconds(deltaMs)`: a frame's length in seconds, capped so a stalled tab never makes the game jump; use it for `dt` in every `update()`. `clockMs(deltaMs)`: frame length in milliseconds for scored clocks (best times, countdowns), following real time up to 1 second and undoing the game speed assist. |
| [`pwa.ts`](../shared/pwa.ts) | Registers the service worker that makes every page work offline, and announces when the arcade is ready offline or has updated. |

> [!NOTE]
> Phaser is the engine the scaffold, the shared toolkit and the tests are built around. A game on another engine needs an `index.html` with a `<div id="game">` and `./main.ts`, and the shared modules that do not import Phaser (settings, sound, trophies, saves, the loader). [`games/drift`](../games/drift), built on three.js, is an example.

## How it works

Every push to `main` publishes the site automatically:

1. **Push** to `main` triggers the [deploy workflow](../.github/workflows/deploy.yml).
2. **GitHub Actions** installs dependencies with `npm ci`, then runs `npm run lint`, `npm test`, `npm run build` and `npm run boot-check`.
3. **The build** type-checks the code, bundles the hub plus every `games/*/index.html` with Vite, and builds the service worker ([`src/sw/sw.ts`](../src/sw/sw.ts)) that precaches all of it and checks each saved file against the build before using it.
4. **GitHub Pages** serves `dist/` at [tmhsdigital.github.io/GH-Arcade](https://tmhsdigital.github.io/GH-Arcade/). After the first visit, the service worker serves every page and game offline and picks up updates automatically.

## Project layout

```
GH-Arcade/
├── index.html              # Arcade hub page
├── 404.html                # "No cabinet" page GitHub Pages shows for missing addresses
├── src/hub/                # Hub script and styles (cards, filters, install, settings and trophies panels)
├── src/sw/                 # Service worker: offline play, and checking saved files against the build
├── games/
│   ├── registry.json       # The list of games shown on the hub
│   ├── _template/          # Starter game copied by `npm run new-game`
│   ├── breakout/           # Neon Breakout (levels and their links in levels.ts)
│   ├── snake/              # Neon Snake
│   ├── stack/              # Neon Stack (rules live in logic.ts, separate from rendering)
│   ├── astro/              # Astro Blaster
│   ├── runner/             # Neon Runner (obstacle patterns in patterns.ts)
│   ├── siege/              # Star Siege (pixel art in art.ts)
│   ├── hop/                # Neon Hop (lane layout in config.ts)
│   ├── pong/               # Neon Pong
│   ├── maze/               # Neon Maze (the maze layouts in maze.ts)
│   ├── pinball/            # Neon Pinball (both tables in table.ts)
│   ├── lander/             # Neon Lander (physics and terrain in rules.ts)
│   ├── mines/              # Neon Mines (board logic in board.ts)
│   ├── golf/               # Neon Golf (the holes as text grids in holes.ts)
│   ├── crates/             # Neon Crates (levels as text grids in levels.ts, the daily level in daily.ts)
│   ├── match/              # Neon Match (board logic in rules.ts)
│   ├── bubbles/            # Neon Bubbles (hex grid in grid.ts)
│   ├── tanks/              # Neon Tanks (terrain, ballistics and the CPU)
│   ├── circuit/            # Neon Circuit (board generation and power flow in board.ts)
│   ├── four/               # Neon Four (board rules in board.ts, the CPU search in cpu.ts)
│   ├── echo/               # Neon Echo (pattern, judging and timing in their own modules)
│   ├── guard/              # Sky Guard (waves in waves.ts, blasts and hits in combat.ts)
│   ├── nonogram/           # Neon Nonogram (puzzle generator and line solver)
│   ├── glide/              # Neon Glide (the cavern in cave.ts)
│   └── drift/              # Drift Rig (three.js; the simulation in sim/, drawing in render/)
├── docs/                   # This guide, and how to play every game
├── shared/                 # Toolkit shared by all games (controls, pause, touch, scenes, ui, ...)
├── vendor/                 # Pinned outside code with its own license (not used while phones are off)
├── public/                 # Favicon, app icons, hub thumbnails and the share image, copied as-is
├── build/                  # Shared page head tags (titles, link previews, CSP) and game-page HTML
├── scripts/new-game.mjs    # Game scaffolder
├── scripts/boot-check.mjs  # Starts every built page in headless Chrome
├── vite.config.ts          # Multi-page build, game auto-discovery and the PWA service worker
└── .github/workflows/      # Pull-request checks, CodeQL scan, build and deploy to GitHub Pages
```

Each Phaser game folder has the same shape: `index.html`, `main.ts` (boots Phaser), `config.ts` (tuning constants), `trophies.ts` and `scenes/` (menu and game). The `index.html` files hold only the canvas container and the script tag; [`build/game-pages.ts`](../build/game-pages.ts) adds the shared head tags, the title from the registry, the back link and the loader to every game page.

## Design decisions

- **Vite multi-page build, not a single-page app.** Each game is an independent page, so one game can't break another, and each one loads only its own code.
- **Shared Phaser chunk.** Phaser is about 350 KB gzipped. It's split into its own file so it downloads once and is cached for every game. three.js, which only Drift Rig uses, is a separate file of about 130 KB gzipped.
- **Procedural art and audio.** Games draw their graphics in code and synthesize their sounds, so each game adds only a few KB on top of Phaser.
- **One input layer.** Games ask `ArcadeControls` about actions ("left", "action") instead of keys, so keyboard, gamepad and touch all work without per-game plumbing.
- **Rules separate from rendering where it pays off.** Neon Stack's rules are pure functions in `logic.ts`, which keeps rotation, wall kicks and line clears easy to test. Snake, Maze, Runner, Hop and Pong keep theirs in Phaser-free modules too (`logic.ts`, `chase.ts`, `rules.ts`), and so does every newer game: Lander's physics, the Mines board, Golf's ball and holes, the Crates rules, the Match board, the Bubbles hex grid, the Tanks terrain, shells and CPU, the rules of Circuit, Four, Echo, Sky Guard, Nonogram and Glide, and Drift Rig's simulation are all tested without Phaser.
- **Offline first.** Everything is precached at build time, and all pages share one font stylesheet so a single visit caches it for every game.
