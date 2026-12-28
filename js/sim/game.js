// Rules engine: count, outs, innings, score, the pitch itself and both AIs.
// It has no rendering or DOM dependencies, so it also runs headless in tests.
import {
  PITCHES, DIFFICULTY, FIELD_POSITIONS, RELEASE, PLATE_Z, PLATE_DIST, CATCH_Z, ZONE,
  zoneDist, USER_TEAM, CPU_TEAM,
} from '../constants.js';
import { makeBall, stepBall, BALL_DT } from './ball.js';
import { Play } from './play.js';
import { makeRng, clamp } from './rng.js';

export const WINDUP = 1.1;
export const SWING_T = 0.15;
const CATCH_S = 1 + (CATCH_Z - PLATE_Z) / PLATE_DIST;
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th', '13th', '14th', '15th'];
export const ordinal = (n) => ORD[n] || `${n}th`;

// Position of a pitch for s in [0, 1] (release to plate) and a little beyond.
export function pitchPos(p, s, out = {}) {
  const ax = p.tx - p.bx, ay = p.ty - p.by;
  if (s <= 1) {
    const k = Math.pow(Math.max(0, s), 2.2);
    out.x = RELEASE.x + (ax - RELEASE.x) * s + p.bx * k;
    out.y = RELEASE.y + (ay - RELEASE.y) * s + p.by * k + p.lob * 4 * s * (1 - s);
    out.z = RELEASE.z + PLATE_DIST * s;
  } else {
    const e = s - 1;
    out.x = p.tx + (ax - RELEASE.x + 2.2 * p.bx) * e;
    out.y = p.ty + (ay - RELEASE.y + 2.2 * p.by - 4 * p.lob) * e;
    out.z = PLATE_Z + PLATE_DIST * e;
  }
  return out;
}

export class Game {
  constructor(opts = {}) {
    this.opts = { innings: 3, difficulty: 'pro', userHome: false, ...opts };
    this.rng = makeRng(this.opts.seed);
    this.diff = DIFFICULTY[this.opts.difficulty] || DIFFICULTY.pro;
    this.innings = this.opts.innings;
    this.user = this.opts.userHome ? 1 : 0;
    this.teams = this.user === 1 ? [CPU_TEAM, USER_TEAM] : [USER_TEAM, CPU_TEAM];
    this.score = [0, 0];
    this.line = [[0], []];
    this.hits = [0, 0];
    this.inning = 1;
    this.half = 0;
    this.outs = 0;
    this.balls = 0;
    this.strikes = 0;
    this.onBase = [];
    this.order = [-1, -1];
    this.nextId = 1;
    this.events = [];
    this.pitch = null;
    this.pending = null;
    this.play = null;
    this.foul = null;
    this.lastType = -1;
    this.abPitches = [];
    this.stats = { pitches: [0, 0], k: [0, 0], bb: [0, 0], hr: [0, 0] };
    this.winner = null;
    this.fielders = FIELD_POSITIONS.map((f) => ({
      ...f, hx: f.x, hz: f.z, tx: f.x, tz: f.z, wait: 0, holdT: 0, moving: false,
      heading: Math.atan2(-f.x, -f.z), threwAt: -9, caughtAt: -9,
      throwSpeed: f.of ? 28 : 32, release: f.of ? 1.05 : 0.6,
    }));
    this.phase = 'prePitch';
    this.phaseT = 0;
    this.cpuDelay = 2.0;
    this.resultDur = 1.6;
    this._newBatter();
  }

  get userBatting() { return this.half === this.user; }
  get battingTeam() { return this.teams[this.half]; }
  get fieldingTeam() { return this.teams[1 - this.half]; }
  get batter() { return this.battingTeam.lineup[this.order[this.half]]; }
  get liveBall() {
    if (this.phase === 'live') return this.play.ball;
    if (this.phase === 'foul') return this.foul.ball;
    return null;
  }

  emit(e) { this.events.push(e); }

  banner(text, sub, forBatting, dur) {
    // tone is from the user's point of view.
    const tone = forBatting == null ? 'neutral' : forBatting === this.userBatting ? 'good' : 'bad';
    this.emit({ type: 'banner', text, sub: sub || '', tone, dur: dur || 1.5 });
  }

  // ---- user input --------------------------------------------------------

  swing(px, py) {
    const p = this.pitch;
    if (!this.userBatting || !p || p.swing) return false;
    if (this.phase === 'pitch') {
      p.swing = { t: p.t, px, py };
    } else if (this.phase === 'afterPitch' && p.t < p.T + 0.22 && p.outcome !== 'swinging') {
      p.swing = { t: p.t, px, py };
      p.outcome = 'swinging';
    } else return false;
    this.emit({ type: 'swing', py });
    return true;
  }

  beginWindup(type, tx, ty) {
    if (this.userBatting || this.phase !== 'prePitch' || this.phaseT < 0.5) return false;
    this.pending = { type, tx, ty, err: null };
    this.phase = 'windup';
    this.phaseT = 0;
    this.emit({ type: 'windup' });
    return true;
  }

  setAccuracy(err) {
    if (this.phase !== 'windup' || !this.pending || this.pending.err != null || this.userBatting) return false;
    this.pending.err = clamp(err, 0, 1);
    this.emit({ type: 'meter', err: this.pending.err });
    return true;
  }

  skip() {
    if (this.phase === 'live' && this.play.hr && this.play.hrLandT != null) this.play.finishNow();
  }

  // ---- main loop ---------------------------------------------------------

  update(dt) {
    switch (this.phase) {
      case 'prePitch':
        this.phaseT += dt;
        if (this.userBatting && this.phaseT >= this.cpuDelay) this._cpuStartPitch();
        break;
      case 'windup':
        this.phaseT += dt;
        if (this.phaseT >= WINDUP) this._release();
        break;
      case 'pitch': {
        const p = this.pitch;
        p.t += dt;
        if (p.cpu && p.cpu.swing && !p.cpu.shown && p.t >= p.T - SWING_T + p.cpu.off) {
          p.cpu.shown = true;
          this.emit({ type: 'swing', py: p.ty });
        }
        if (p.t >= p.T) this._resolvePitch();
        break;
      }
      case 'afterPitch': {
        const p = this.pitch;
        p.t += dt;
        if (!p.popped && p.t >= p.T * CATCH_S) {
          p.popped = true;
          this.emit({ type: 'glove', pitch: true });
        }
        if (p.t >= p.T * CATCH_S + 0.4) this._applyPitchResult();
        break;
      }
      case 'foul': {
        const f = this.foul;
        f.t += dt;
        f.acc += dt;
        while (f.acc >= BALL_DT) {
          f.acc -= BALL_DT;
          stepBall(f.ball);
        }
        if (f.t > 1.5 || (f.ball.bounces > 0 && f.t > 0.7)) this._applyFoul();
        break;
      }
      case 'live':
        this.play.update(dt);
        if (this.play.over) this._applyPlay();
        break;
      case 'result':
        this.phaseT += dt;
        this._jogHome(dt);
        if (this.phaseT >= this.resultDur) this._advance();
        break;
      case 'switch':
        this.phaseT += dt;
        if (this.phaseT >= 2.8) this._toPrePitch();
        break;
      default:
        break;
    }
  }

  _toPrePitch() {
    this.phase = 'prePitch';
    this.phaseT = 0;
    this.pitch = null;
    this.play = null;
    this.foul = null;
    this.pending = null;
    this.cpuDelay = 1.5 + this.rng() * 1.1;
    for (const f of this.fielders) {
      f.x = f.tx = f.hx;
      f.z = f.tz = f.hz;
      f.moving = false;
      f.wait = 0;
      f.heading = Math.atan2(-f.x, -f.z);
    }
    this.emit({ type: 'ready' });
  }

  _jogHome(dt) {
    for (const f of this.fielders) {
      const dx = f.hx - f.x, dz = f.hz - f.z;
      const d = Math.hypot(dx, dz);
      f.moving = d > 0.4;
      if (!f.moving) continue;
      const step = Math.min(d, 6.5 * dt);
      f.x += (dx / d) * step;
      f.z += (dz / d) * step;
      f.heading = Math.atan2(dx, dz);
    }
  }

  _newBatter() {
    this.balls = 0;
    this.strikes = 0;
    this.abOver = false;
    this.abPitches = [];
    this.order[this.half] = (this.order[this.half] + 1) % 9;
    this.batterId = this.nextId++;
  }

  // ---- pitching ----------------------------------------------------------

  _cpuStartPitch() {
    const rng = this.rng, b = this.balls, s = this.strikes;
    const w = [50, 16, 18, 16];
    if (s === 2) { w[1] += 8; w[2] += 8; w[0] -= 10; }
    if (b === 3) { w[0] += 30; }
    if (this.lastType >= 0) w[this.lastType] *= 0.75;
    const type = rng.pick(w);
    let pStrike = this.diff.cpuZone;
    if (b === 3) pStrike += 0.22;
    else if (s === 2 && b < 2) pStrike -= 0.2;
    else if (b === 2 && s < 2) pStrike += 0.08;
    const cx = (ZONE.x0 + ZONE.x1) / 2, cy = (ZONE.y0 + ZONE.y1) / 2;
    const hw = (ZONE.x1 - ZONE.x0) / 2, hh = (ZONE.y1 - ZONE.y0) / 2;
    let tx, ty;
    if (rng() < pStrike) {
      // Work the edges more often than the heart of the plate.
      const edge = () => (rng() < 0.62 ? rng.range(0.5, 0.95) : rng.range(0, 0.5)) * (rng() < 0.5 ? -1 : 1);
      tx = cx + edge() * hw;
      ty = cy + edge() * hh;
    } else {
      const out = rng.range(0.05, 0.24);
      const side = rng.pick([3, 2, 2, 1]); // low, away, in, high
      if (side === 0) { tx = cx + rng.range(-1, 1) * hw; ty = ZONE.y0 - out; }
      else if (side === 1) { tx = ZONE.x1 + out; ty = cy + rng.range(-1, 1) * hh; }
      else if (side === 2) { tx = ZONE.x0 - out; ty = cy + rng.range(-1, 1) * hh; }
      else { tx = cx + rng.range(-1, 1) * hw; ty = ZONE.y1 + out; }
    }
    tx += rng.gauss() * this.diff.cpuScatter;
    ty += rng.gauss() * this.diff.cpuScatter;
    this.pending = { type, tx, ty, err: 0 };
    this.phase = 'windup';
    this.phaseT = 0;
    this.emit({ type: 'windup' });
  }

  _release() {
    const pd = this.pending, def = PITCHES[pd.type], rng = this.rng;
    let tx = pd.tx, ty = pd.ty;
    if (!this.userBatting) {
      const err = pd.err == null ? 1 : pd.err;
      const rad = (0.012 + 0.3 * Math.pow(err, 1.25)) * this.diff.userScatter;
      const a = rng() * Math.PI * 2, m = rad * (0.45 + 0.55 * rng());
      tx += Math.cos(a) * m;
      ty += Math.sin(a) * m;
    }
    ty = Math.max(0.06, ty);
    const mph = def.mph + rng.gauss() * 1.1;
    const scale = this.userBatting ? this.diff.pitchTime : 1.45;
    const p = {
      type: pd.type, def, mph, T: (PLATE_DIST / (mph * 0.44704)) * scale, t: 0,
      tx, ty, bx: def.bx, by: def.by, lob: def.lob, swing: null, outcome: null, cpu: null,
      inZone: zoneDist(tx, ty) >= -0.037,
    };
    this.pitch = p;
    if (!this.userBatting) this._cpuBatterPlan(p);
    this.stats.pitches[1 - this.half]++;
    this.phase = 'pitch';
    this.phaseT = 0;
    this.emit({ type: 'release', name: def.name, mph: Math.round(mph) });
  }

  // The CPU hitter commits as the ball leaves the hand.
  _cpuBatterPlan(p) {
    const rng = this.rng, d = this.diff;
    const dz = zoneDist(p.tx, p.ty);
    const decep = [0.1, 0.55, 0.5, 0.45][p.type];
    const dzA = zoneDist(p.tx - p.bx * decep, p.ty - p.by * decep);
    let ps = dzA > 0 ? 0.6 + Math.min(dzA, 0.2) * 1.1 : Math.max(0.02, 0.52 + dzA * 3.3) * d.cpuChase;
    if (this.strikes === 2) ps += 0.2;
    else if (this.balls === 3) ps -= 0.22;
    else if (this.balls === 0 && this.strikes === 0) ps -= 0.1;
    const plan = { swing: rng() < clamp(ps, 0.02, 0.97), off: rng.gauss() * 0.02, result: 'take' };
    p.cpu = plan;
    if (!plan.swing) return;
    let pc = d.cpuContact;
    pc -= Math.max(0, -dz) * 2.4;
    if (dz >= 0 && dz < 0.07) pc -= 0.06;
    pc -= Math.hypot(p.bx, p.by) * 0.22;
    if (this.lastType >= 0 && this.lastType !== p.type && Math.abs(PITCHES[this.lastType].mph - p.def.mph) > 6) pc -= 0.07;
    if (rng() > clamp(pc, 0.08, 0.95)) { plan.result = 'miss'; return; }
    if (rng() < 0.4 + (dz < 0.05 ? 0.14 : 0)) { plan.result = 'foul'; return; }
    const centre = Math.max(0, dz - 0.08) * 1.1;
    const q = clamp((rng() + rng() + rng()) / 3 + centre + (d.cpuPower - 1) * 0.5 - Math.max(0, -dz) * 1.5, 0, 1);
    plan.result = 'inplay';
    plan.ev = 28.5 + 20.5 * Math.pow(q, 0.85) + rng.gauss() * 1.5;
    plan.la = clamp(12 + rng.gauss() * 15, -25, 58);
    plan.spray = clamp(rng.gauss() * 22, -44, 44);
  }

  _resolvePitch() {
    const p = this.pitch, rng = this.rng;
    this.lastType = p.type;
    if (this.userBatting) {
      if (!p.swing) return this._take(p);
      const W = this.diff.W, Rc = this.diff.Rc;
      const dtc = p.swing.t + SWING_T - p.T; // negative = early, positive = late
      const dx = p.tx - p.swing.px, dy = p.ty - p.swing.py;
      const d = Math.hypot(dx, dy), a = Math.abs(dtc) / W;
      p.timing = dtc;
      this.emit({ type: 'timing', dtc, a });
      if (a > 1.3 || d > Rc * 1.3) return this._miss(p);
      if (a > 1 || d > Rc) return this._foul(p, dtc);
      const spray = (dtc / W) * 52 + rng.gauss() * 4;
      if (Math.abs(spray) > 45) return this._foul(p, dtc);
      const q = 1 - (d / Rc) ** 2, tq = 1 - 0.45 * a * a;
      const ev = 25 + 23 * q * tq + rng.gauss() * 1.4;
      const la = clamp(13 + (dy / Rc) * 36 + rng.gauss() * 4, -28, 62);
      return this._inPlay(p, ev, la, spray);
    }
    const c = p.cpu;
    if (!c.swing) return this._take(p);
    p.swing = { t: p.T - SWING_T, px: p.tx, py: p.ty };
    if (c.result === 'miss') return this._miss(p);
    if (c.result === 'foul') return this._foul(p, rng.gauss() * 0.1);
    return this._inPlay(p, c.ev, c.la, c.spray);
  }

  _take(p) {
    p.outcome = p.inZone ? 'called' : 'ball';
    this.phase = 'afterPitch';
  }

  _miss(p) {
    p.outcome = 'swinging';
    this.phase = 'afterPitch';
    this.emit({ type: 'whiff' });
  }

  _foul(p, dtc) {
    const rng = this.rng;
    p.outcome = 'foul';
    const back = rng() < 0.3;
    const side = dtc >= 0 ? 1 : -1;
    const ang = back ? Math.PI + rng.range(-0.7, 0.7) : side * rng.range(0.9, 1.45);
    const ev = rng.range(17, 33), la = (back ? rng.range(25, 60) : rng.range(-5, 45)) * Math.PI / 180;
    const ball = makeBall(p.tx, Math.max(0.3, p.ty), PLATE_Z,
      ev * Math.cos(la) * Math.sin(ang), ev * Math.sin(la), -ev * Math.cos(la) * Math.cos(ang));
    this.foul = { ball, t: 0, acc: 0 };
    this.phase = 'foul';
    this.emit({ type: 'contact', ev, foul: true });
  }

  _inPlay(p, ev, laDeg, sprayDeg) {
    p.outcome = 'inplay';
    const th = sprayDeg * Math.PI / 180, l = laDeg * Math.PI / 180;
    const ball = makeBall(p.tx, Math.max(0.35, p.ty), PLATE_Z,
      ev * Math.cos(l) * Math.sin(th), ev * Math.sin(l), -ev * Math.cos(l) * Math.cos(th));
    this.abPitches.push({ x: p.tx, y: p.ty, kind: 'inplay' });
    this.play = new Play({
      ball, fielders: this.fielders, onBase: this.onBase, outs: this.outs,
      batterId: this.batterId, events: this.events, la: laDeg,
    });
    this.phase = 'live';
    this.emit({ type: 'contact', ev, la: laDeg, hr: this.play.hr });
  }

  // ---- outcomes ----------------------------------------------------------

  _toResult(dur) {
    this.phase = 'result';
    this.phaseT = 0;
    this.resultDur = dur;
    this.emit({ type: 'state' });
  }

  _applyPitchResult() {
    const p = this.pitch;
    if (p.outcome === 'ball') {
      this.abPitches.push({ x: p.tx, y: p.ty, kind: 'ball' });
      this.balls++;
      if (this.balls >= 4) {
        this._walk();
        return this._toResult(1.6);
      }
      this.banner('BALL', `${this.balls} - ${this.strikes}`, null, 0.9);
      this.emit({ type: 'call', call: 'ball' });
      return this._toResult(0.9);
    }
    this.abPitches.push({ x: p.tx, y: p.ty, kind: 'strike' });
    this.strikes++;
    this.emit({ type: 'call', call: 'strike' });
    if (this.strikes >= 3) {
      this.outs++;
      this.abOver = true;
      this.stats.k[1 - this.half]++;
      this.banner('STRIKEOUT', p.outcome === 'called' ? 'Caught looking' : 'Swinging', false, 1.6);
      return this._toResult(1.7);
    }
    this.banner('STRIKE', p.outcome === 'called' ? 'Called' : 'Swinging', null, 0.9);
    this._toResult(0.9);
  }

  _applyFoul() {
    const p = this.pitch;
    this.abPitches.push({ x: p.tx, y: p.ty, kind: 'foul' });
    if (this.strikes < 2) this.strikes++;
    this.banner('FOUL', `${this.balls} - ${this.strikes}`, null, 0.9);
    this._toResult(0.9);
  }

  _walk() {
    const at = (b) => this.onBase.find((r) => r.base === b);
    const r1 = at(1), r2 = at(2), r3 = at(3);
    let scored = 0;
    if (r1) {
      if (r2) {
        if (r3) {
          this.onBase = this.onBase.filter((r) => r !== r3);
          scored = 1;
        }
        r2.base = 3;
      }
      r1.base = 2;
    }
    this.onBase.push({ id: this.batterId, base: 1 });
    this.abOver = true;
    this.stats.bb[this.half]++;
    if (scored) this._addRuns(scored);
    this.banner('WALK', scored ? 'Run scores' : 'Ball four', true, 1.5);
  }

  _addRuns(n) {
    if (!n) return;
    this.score[this.half] += n;
    this.line[this.half][this.inning - 1] += n;
    this.emit({ type: 'runs', n, user: this.userBatting });
  }

  _applyPlay() {
    const r = this.play.result;
    this.outs += r.outsMade;
    this.onBase = r.onBase;
    this.abOver = true;
    if (r.hit) this.hits[this.half]++;
    if (r.hr) this.stats.hr[this.half]++;
    this._addRuns(r.runs);
    const sub = r.runs ? `${r.runs} run${r.runs > 1 ? 's' : ''} score${r.runs > 1 ? '' : 's'}` : '';
    const good = r.hit || r.runs > 0 || (!r.batterOut && r.outsMade === 0);
    this.banner(r.desc, sub, good, r.hr ? 2.4 : 1.7);
    this._toResult(r.hr ? 2.4 : 1.9);
  }

  _walkOff() {
    return this.half === 1 && this.inning >= this.innings && this.score[1] > this.score[0];
  }

  _advance() {
    if (this._walkOff()) return this._gameOver();
    if (this.outs >= 3) return this._switchSides();
    if (this.abOver) this._newBatter();
    this._toPrePitch();
  }

  _switchSides() {
    this.outs = 0;
    this.onBase = [];
    this.lastType = -1;
    if (this.half === 0) {
      if (this.inning >= this.innings && this.score[1] > this.score[0]) return this._gameOver();
      this.half = 1;
      this.line[1].push(0);
    } else {
      const tied = this.score[0] === this.score[1];
      if (this.inning >= this.innings && (!tied || this.inning >= this.innings + 6)) return this._gameOver();
      this.inning++;
      this.half = 0;
      this.line[0].push(0);
    }
    this._newBatter();
    this.pitch = null;
    this.play = null;
    this.foul = null;
    this.phase = 'switch';
    this.phaseT = 0;
    const extra = this.inning > this.innings ? ' · Extra innings' : '';
    this.banner(`${this.half === 0 ? 'TOP' : 'BOTTOM'} ${ordinal(this.inning).toUpperCase()}`,
      `${this.battingTeam.name} batting${extra}`, null, 2.4);
    this.emit({ type: 'sides' });
  }

  _gameOver() {
    this.phase = 'over';
    const [a, h] = this.score;
    this.winner = a === h ? -1 : a > h ? 0 : 1;
    this.emit({ type: 'gameOver', winner: this.winner, userWon: this.winner === this.user });
  }
}
