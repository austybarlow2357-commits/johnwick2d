import { Game } from './game/game.js';
import { WEAPONS } from './game/weapons.js';
import { loadTextures } from './render/textures.js';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const game = new Game(canvas);

// Exposed for the screenshot / smoke-test tooling and for tinkering in console.
(window as unknown as { __game: Game }).__game = game;
(window as unknown as { __weapons: typeof WEAPONS }).__weapons = WEAPONS;

// The house textures load before the first floor plate bakes; if they land
// late, the current room re-bakes so the surfaces still read as real.
loadTextures().then(() => {
  game.rebakeRoom();
});

game.start();

// Smoke-test hook: collect runtime errors so the screenshot harness can report them.
const errors: string[] = [];
(window as unknown as { __errors: string[] }).__errors = errors;
window.addEventListener('error', (e) => errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));

// Rough fps meter for the same purpose.
let frames = 0;
let fpsAt = performance.now();
const countFrame = () => {
  frames++;
  const now = performance.now();
  if (now - fpsAt > 1000) {
    (window as unknown as { __fps: number }).__fps = Math.round((frames * 1000) / (now - fpsAt));
    frames = 0;
    fpsAt = now;
  }
  requestAnimationFrame(countFrame);
};
requestAnimationFrame(countFrame);

const boot = document.getElementById('boot');
if (boot) {
  requestAnimationFrame(() => boot.remove());
}