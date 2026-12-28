// Entry point: owns the frame loop and turns mouse, touch and keyboard input
// into the three things a player can do — aim, swing, and throw.
import { Game, WINDUP } from './sim/game.js';
import { AIM, ZONE } from './constants.js';
import { View } from './render/view.js';
import { UI } from './ui.js';
import { Sfx } from './audio.js';

const canvas = document.getElementById('stage');
const view = new View(canvas);
const sfx = new Sfx();
const STORE = 'mybaseball2.options';
const METER_START = 0.6, METER_IDEAL = 0.061;

let game = null;
let paused = false;
let touch = false;
let last = performance.now();
const keys = new Set();
const state = { aim: { x: 0, y: (ZONE.y0 + ZONE.y1) / 2 }, meterR: null, meterLocked: false };

const ui = new UI({
  selectPitch: (i) => ui.setPitch(i),
  pause: () => togglePause(),
  toggleSound: () => {
    sfx.start();
    sfx.setOn(!sfx.on);
    ui.setSound(sfx.on);
  },
  action: () => action(),
});
ui.setPitch(0);

function loadOptions() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || {};
  } catch {
    return {};
  }
}

function openStart() {
  paused = true;
  ui.showStart(loadOptions(), (o) => {
    try {
      localStorage.setItem(STORE, JSON.stringify(o));
    } catch { /* private mode: options just are not remembered */ }
    sfx.start();
    ui.closeModal();
    game = new Game(o);
    view.setTeams(game);
    ui.lastPitch = '';
    ui.sig = '';
    state.aim = { x: 0, y: (ZONE.y0 + ZONE.y1) / 2 };
    paused = false;
    const first = game.userBatting ? 'You bat first' : 'You pitch first';
    ui.showBanner({ text: 'PLAY BALL', sub: first, tone: 'neutral', dur: 2 });
    sfx.cheer(0.8, 2);
  });
}

function togglePause() {
  if (!game || game.phase === 'over') return;
  if (ui.modalOpen) {
    if (!paused) return;
    ui.closeModal();
    paused = false;
    return;
  }
  paused = true;
  ui.showPause(() => {
    ui.closeModal();
    paused = false;
  }, () => {
    game = null;
    openStart();
  });
}

function meterRadius(t) {
  return Math.max(0, METER_START * (1 - t / WINDUP));
}

function action() {
  if (!game || paused || ui.modalOpen) return;
  sfx.start();
  const ph = game.phase;
  if (game.userBatting) {
    if (ph === 'pitch' || ph === 'afterPitch') game.swing(state.aim.x, state.aim.y);
  } else if (ph === 'prePitch') {
    if (game.beginWindup(ui.pitchSel, state.aim.x, state.aim.y)) {
      state.meterLocked = false;
      state.meterR = METER_START;
    }
  } else if (ph === 'windup' && !state.meterLocked) {
    const r = meterRadius(game.phaseT);
    if (game.setAccuracy(Math.abs(r - METER_IDEAL) / 0.22)) {
      state.meterLocked = true;
      state.meterR = r;
    }
  }
  if (ph === 'live') game.skip();
}

function handleEvent(e) {
  view.onEvent(e, game);
  ui.onEvent(e);
  switch (e.type) {
    case 'contact':
      sfx.play('crack', e.ev);
      if (!e.foul) sfx.cheer(e.hr ? 1.6 : 0.7, e.hr ? 6 : 1.6);
      if (e.hr) sfx.play('charge');
      break;
    case 'glove': sfx.play('glove'); break;
    case 'whiff': sfx.play('whiff'); break;
    case 'bounce': sfx.play('bounce'); break;
    case 'wall': sfx.play('wall'); break;
    case 'call': sfx.play(e.call); break;
    case 'out': sfx.play('out'); break;
    case 'score': sfx.cheer(1.2, 2.5); break;
    case 'runs': if (e.user) sfx.cheer(1.3, 3); break;
    case 'gameOver':
      paused = true;
      if (e.userWon) {
        sfx.play('charge');
        sfx.cheer(1.6, 6);
        view.fireworks();
      }
      setTimeout(() => ui.showGameOver(game, () => {
        game = null;
        openStart();
      }), 900);
      break;
    default: break;
  }
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (game && !paused) {
    // Keyboard aiming.
    const sx = ((keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0)) * view.screenRight;
    const sy = (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0) - (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0);
    if (sx || sy) {
      state.aim.x = Math.min(AIM.x1, Math.max(AIM.x0, state.aim.x + sx * 0.8 * dt));
      state.aim.y = Math.min(AIM.y1, Math.max(AIM.y0, state.aim.y + sy * 0.8 * dt));
    }
    game.update(dt);
    if (game.phase === 'windup' && !game.userBatting) {
      if (!state.meterLocked) state.meterR = meterRadius(game.phaseT);
    } else state.meterR = null;
    const evs = game.events.splice(0);
    for (const e of evs) handleEvent(e);
    ui.tick(dt);
  }
  view.update(game, paused && game ? 0 : dt, state);
  ui.refresh(game, touch);
  requestAnimationFrame(frame);
}

// ---- input ----------------------------------------------------------------

function pointerAim(e) {
  if (!game || paused) return;
  const r = canvas.getBoundingClientRect();
  const a = view.aimFromPointer(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
  if (a && (view.mode === 'bat' || view.mode === 'pitch')) state.aim = a;
}
canvas.addEventListener('pointermove', pointerAim);
canvas.addEventListener('pointerdown', (e) => {
  const wasTouch = touch;
  touch = e.pointerType === 'touch';
  if (touch !== wasTouch) ui.sig = '';
  pointerAim(e);
  if (!touch) action();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    togglePause();
    return;
  }
  if (ui.modalOpen) return;
  if (e.code === 'KeyM') {
    sfx.start();
    sfx.setOn(!sfx.on);
    ui.setSound(sfx.on);
    return;
  }
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (!e.repeat) action();
    return;
  }
  const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
  if (n >= 0) ui.setPitch(n);
  if (e.code.startsWith('Arrow')) e.preventDefault();
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  if (game && !paused && game.phase !== 'over') togglePause();
});

function resize() {
  view.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
resize();
openStart();
requestAnimationFrame(frame);

// Handy when poking at the game from the browser console.
window.__baseball = { get game() { return game; }, view, state };
