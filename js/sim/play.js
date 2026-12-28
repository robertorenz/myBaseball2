// One ball in play: fielders converge, runners advance, throws go round the
// horn. Everything is automatic for both clubs; the batter and the pitcher are
// the only roles a person controls.
import { BASE_DIST, basePos } from '../constants.js';
import { stepBall, predict, BALL_DT } from './ball.js';

const REACH = 2.5;
const hyp = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

export class Play {
  constructor({ ball, fielders, onBase, outs, batterId, events, la }) {
    this.ball = ball;
    this.fielders = fielders;
    this.events = events;
    this.outs = outs;
    this.startOuts = outs;
    this.la = la;
    this.t = 0;
    this.acc = 0;
    this.state = 'flying';
    this.holder = null;
    this.throw = null;
    this.over = false;
    this.endT = -1;
    this.idleT = 0;
    this.reevalT = 0;
    this.hr = false;
    this.hrLandT = null;
    this.caught = false;
    this.outLog = [];
    this.runLog = [];
    this.result = null;
    this.landing = null;

    const occupied = (b) => onBase.some((r) => r.base === b);
    this.runners = onBase.map((r) => ({
      id: r.id, from: r.base, to: r.base, prog: 0, running: false, out: false, scored: false,
      isBatter: false, delay: 0.05, speed: 8.4, startBase: r.base,
      forced: r.base === 1 || (r.base === 2 && occupied(1)) || (r.base === 3 && occupied(1) && occupied(2)),
    }));
    this.batter = {
      id: batterId, from: 0, to: 1, prog: 0, running: true, out: false, scored: false,
      isBatter: true, delay: 0.38, speed: 7.8, startBase: 0, forced: true,
    };
    this.runners.push(this.batter);
    this._plan();
  }

  // ---- setup -------------------------------------------------------------

  _plan() {
    const pr = predict(this.ball);
    this.samples = pr.samples;
    for (const f of this.fielders) {
      f.wait = f.react;
      f.tx = f.x;
      f.tz = f.z;
      f.holdT = 0;
      f.threwAt = f.caughtAt = -9;
    }
    if (pr.homeRun) {
      this.hr = true;
      this.willCatch = false;
      for (const r of this.runners) {
        r.running = true;
        r.to = r.from + 1;
        r.speed = 9.5;
      }
      // The nearest outfielder drifts back to watch it leave.
      const last = this.samples[this.samples.length - 1];
      const ofs = this.fielders.filter((f) => f.of);
      ofs.sort((a, b) => hyp(a.x, a.z, last.x, last.z) - hyp(b.x, b.z, last.x, last.z));
      const k = 0.96;
      ofs[0].tx = last.x * k;
      ofs[0].tz = last.z * k;
      this.chaser = ofs[0];
      this.cover = [null, null, null, null];
      return;
    }

    let best = null;
    for (const f of this.fielders) {
      const it = this._intercept(f);
      if (!best || it.t < best.t) best = { ...it, f };
    }
    this.chaser = best.f;
    this.intercept = best;
    this.willCatch = best.air;
    this.chaser.tx = best.x;
    this.chaser.tz = best.z;
    const first = this.samples.find((s) => s.b > 0);
    if (first && this.ball.vy > 4) this.landing = { x: first.x, z: first.z, t: first.t };

    // Who covers which bag.
    const by = {};
    for (const f of this.fielders) by[f.pos] = f;
    const used = new Set([this.chaser]);
    const pick = (list) => {
      for (const p of list) {
        if (!used.has(by[p])) {
          used.add(by[p]);
          return by[p];
        }
      }
      return null;
    };
    const left = best.x < 0;
    this.cover = [null, null, null, null];
    this.cover[0] = pick(['C', 'P', '1B']);
    this.cover[1] = pick(['1B', 'P', '2B']);
    this.cover[3] = pick(['3B', 'SS', 'P']);
    this.cover[2] = pick(left ? ['2B', 'SS'] : ['SS', '2B']);
    for (let b = 0; b < 4; b++) {
      const f = this.cover[b];
      if (!f) continue;
      const bp = basePos(b);
      f.tx = bp.x;
      f.tz = bp.z;
    }
    for (const f of this.fielders) {
      if (used.has(f)) continue;
      // Everyone else drifts toward the ball as backup.
      f.tx = f.x + (best.x - f.x) * 0.4;
      f.tz = f.z + (best.z - f.z) * 0.4;
    }

    // Runners read the ball off the bat.
    const twoOut = this.outs === 2;
    const lead = this._leadFirst();
    if (this.willCatch && !twoOut) {
      for (const r of lead) if (!r.isBatter) r.forced = false;
    } else {
      for (const r of lead) {
        if (r.isBatter) continue;
        if (r.forced || twoOut || this._shouldAdvance(r, 0.2)) {
          r.to = r.from + 1;
          r.running = true;
          r.prog = 0.1; // primary lead plus the jump off the bat
        }
      }
    }
  }

  _intercept(f) {
    const ss = this.samples;
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      if (s.y > REACH) continue;
      const need = f.react + Math.max(0, hyp(f.x, f.z, s.x, s.z) - 0.8) / f.speed;
      if (need <= s.t) return { t: s.t, x: s.x, z: s.z, air: s.b === 0 && !s.w };
    }
    const last = ss[ss.length - 1];
    const need = f.react + hyp(f.x, f.z, last.x, last.z) / f.speed;
    return { t: Math.max(last.t, need), x: last.x, z: last.z, air: false };
  }

  _leadFirst() {
    return [...this.runners].sort((a, b) => b.from + b.prog - (a.from + a.prog));
  }

  // ---- queries -----------------------------------------------------------

  runnerPos(r) {
    const a = basePos(r.from), b = basePos(r.to);
    return { x: a.x + (b.x - a.x) * r.prog, z: a.z + (b.z - a.z) * r.prog };
  }

  _runnerEta(r) {
    return Math.max(0, r.delay) + ((1 - r.prog) * BASE_DIST) / r.speed;
  }

  // Seconds until the defence could have the ball at a base.
  _ballEta(base) {
    const bp = basePos(base);
    if (this.state === 'flying') {
      const c = this.chaser, it = this.intercept;
      return Math.max(0, it.t - this.t) + c.release + hyp(it.x, it.z, bp.x, bp.z) / c.throwSpeed;
    }
    if (this.state === 'held') {
      const h = this.holder;
      const d = hyp(h.x, h.z, bp.x, bp.z);
      return Math.min(Math.max(0, h.holdT) + d / h.throwSpeed, d / h.speed);
    }
    if (this.state === 'thrown') {
      const rem = this.throw.dur - this.throw.t;
      if ((this.throw.base & 3) === (base & 3)) return rem;
      const from = basePos(this.throw.base);
      return rem + 0.45 + hyp(from.x, from.z, bp.x, bp.z) / 33;
    }
    return 0;
  }

  _shouldAdvance(r, margin) {
    if (this.hr) return true;
    if (this.outs >= 3 || r.from >= 4) return false;
    const nb = r.from + 1;
    for (const o of this.runners) {
      if (o === r || o.out || o.scored) continue;
      if (!o.running && o.from === nb) return false;
    }
    return BASE_DIST / r.speed + 0.1 + margin < this._ballEta(nb);
  }

  // ---- frame update ------------------------------------------------------

  update(dt) {
    if (this.over) return;
    this.t += dt;

    if (this.state === 'flying' || this.hr) {
      this.acc += dt;
      while (this.acc >= BALL_DT) {
        this.acc -= BALL_DT;
        const nb = this.ball.bounces, w = this.ball.wallHit;
        stepBall(this.ball);
        if (this.ball.bounces !== nb && nb < 3) this.events.push({ type: 'bounce' });
        if (this.ball.wallHit && !w) this.events.push({ type: 'wall' });
        if (this.hr) {
          if (this.ball.homeRun && this.hrLandT == null && this.ball.y < 6) {
            this.hrLandT = this.t;
            this.events.push({ type: 'hrLand' });
          }
        } else if (this._tryField()) break;
      }
    } else if (this.state === 'thrown') {
      const th = this.throw;
      th.t += dt;
      const s = Math.min(1, th.t / th.dur);
      this.ball.x = th.sx + (th.ex - th.sx) * s;
      this.ball.z = th.sz + (th.ez - th.sz) * s;
      this.ball.y = th.sy + (th.ey - th.sy) * s + 4 * th.h * s * (1 - s);
      if (s >= 1) {
        this.holder = th.to;
        this.holder.holdT = 0.42;
        this.holder.caughtAt = this.t;
        this.state = 'held';
        this.throw = null;
        this.events.push({ type: 'glove' });
      }
    }
    if (this.state === 'held') this._holderLogic(dt);

    this._moveFielders(dt);
    this._moveRunners(dt);
    this._checkOuts();
    this._checkEnd(dt);
  }

  _tryField() {
    const c = this.chaser, b = this.ball;
    const air = b.bounces === 0 && !b.wallHit;
    if (air && !this.willCatch) return false;
    if (b.y > REACH + 0.2) return false;
    if (hyp(c.x, c.z, b.x, b.z) > 1.5) return false;
    this.holder = c;
    this.state = 'held';
    c.caughtAt = this.t;
    if (air) {
      this.caught = true;
      c.holdT = c.of ? 0.9 : 0.5;
      this.events.push({ type: 'glove', fly: true });
      this._out(this.batter, 'fly');
      for (const r of this.runners) r.forced = false;
      if (this.outs < 3) {
        for (const r of this._leadFirst()) {
          if (r.out || r.scored || r.running) continue;
          if (this._shouldAdvance(r, 0.1)) {
            r.to = r.from + 1;
            r.prog = 0;
            r.delay = 0.05;
            r.running = true;
            r.tagUp = true;
          }
        }
      }
    } else {
      c.holdT = c.release;
      this.events.push({ type: 'glove' });
    }
    return true;
  }

  _holderLogic(dt) {
    const h = this.holder;
    this.ball.x = h.x;
    this.ball.z = h.z;
    this.ball.y = 1.25;
    this.ball.vx = this.ball.vy = this.ball.vz = 0;
    h.holdT -= dt;
    if (h.holdT > 0 || this.outs >= 3) return;
    const plan = this._decide(h);
    if (plan.type === 'throw') this._startThrow(h, plan.base);
    else if (plan.type === 'run') {
      const bp = basePos(plan.base);
      h.tx = bp.x;
      h.tz = bp.z;
    }
  }

  _decide(h) {
    const live = this.runners.filter((r) => r.running && !r.out && !r.scored);
    let best = null;
    for (const r of live) {
      const bp = basePos(r.to);
      const tr = this._runnerEta(r);
      const d = hyp(h.x, h.z, bp.x, bp.z);
      const cov = this.cover[r.to & 3];
      let tThrow = Infinity, wait = false;
      if (cov && cov !== h) {
        const covEta = Math.max(0, cov.wait) + hyp(cov.x, cov.z, bp.x, bp.z) / cov.speed;
        const fly = d / h.throwSpeed;
        tThrow = Math.max(fly, covEta);
        wait = covEta > fly + 0.03;
      }
      const tRun = Math.max(0, d - 0.6) / h.speed;
      const useRun = tRun <= tThrow + 0.2;
      const tb = useRun ? tRun : tThrow;
      const margin = tr - tb - (r.forced ? 0 : 0.12);
      if (margin <= 0.02) continue;
      const cand = { base: r.to, margin, type: useRun ? 'run' : wait ? 'wait' : 'throw' };
      if (!best || cand.base > best.base) best = cand;
    }
    if (best) return best;
    if (!live.length) return { type: 'hold' };
    // No out available: get the ball in ahead of the lead runner.
    let leadTo = 0;
    for (const r of live) leadTo = Math.max(leadTo, r.to);
    const nb = Math.min(leadTo + 1, 4);
    const bp = basePos(nb);
    const cov = this.cover[nb & 3];
    const deep = h.of || Math.hypot(h.x, h.z) > 48;
    if (!deep || !cov || cov === h || hyp(h.x, h.z, bp.x, bp.z) < 4) return { type: 'hold' };
    return { type: 'throw', base: nb };
  }

  _startThrow(h, base) {
    const bp = basePos(base);
    const to = this.cover[base & 3];
    const d = hyp(h.x, h.z, bp.x, bp.z);
    const dur = Math.max(0.12, d / h.throwSpeed);
    this.throw = {
      sx: h.x, sy: 1.75, sz: h.z, ex: bp.x, ey: 1.25, ez: bp.z,
      t: 0, dur, h: Math.min(5, (9.81 * dur * dur) / 8), base, to,
    };
    h.threwAt = this.t;
    h.heading = Math.atan2(bp.x - h.x, bp.z - h.z);
    this.state = 'thrown';
    this.holder = null;
    this.events.push({ type: 'throw' });
  }

  _moveFielders(dt) {
    const c = this.chaser;
    if (this.state === 'flying' && !this.hr && (this.ball.rolling || this.ball.stopped || this.t > this.intercept.t + 0.25)) {
      c.tx = this.ball.x;
      c.tz = this.ball.z;
    }
    for (const f of this.fielders) {
      f.moving = false;
      if (f.wait > 0) {
        f.wait -= dt;
        continue;
      }
      const dx = f.tx - f.x, dz = f.tz - f.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.12) continue;
      const step = Math.min(d, f.speed * dt);
      f.x += (dx / d) * step;
      f.z += (dz / d) * step;
      if (d > 0.5) {
        f.heading = Math.atan2(dx, dz);
        f.moving = true;
      }
    }
  }

  _moveRunners(dt) {
    this.reevalT -= dt;
    const reeval = this.reevalT <= 0;
    if (reeval) this.reevalT = 0.2;
    for (const r of this._leadFirst()) {
      if (r.out || r.scored) continue;
      if (!r.running) {
        // A runner standing on a bag takes the next one if the ball is far away.
        const loose = (this.state === 'flying' && !this.willCatch) ||
          (this.state === 'thrown' && (this.throw.base & 3) !== ((r.from + 1) & 3));
        if (reeval && loose && !this.hr && r.from > 0 && this._shouldAdvance(r, 0.4)) {
          r.to = r.from + 1;
          r.prog = 0;
          r.delay = 0;
          r.running = true;
        }
        continue;
      }
      if (r.delay > 0) {
        r.delay -= dt;
        continue;
      }
      r.prog += (r.speed * dt) / BASE_DIST;
      if (r.prog < 1) continue;
      r.from = r.to;
      r.prog = 0;
      r.forced = false;
      if (r.from >= 4) {
        r.scored = true;
        r.running = false;
        this.runLog.push({ id: r.id, t: this.t });
        this.events.push({ type: 'score' });
        continue;
      }
      if (this._shouldAdvance(r, 0.15)) r.to = r.from + 1;
      else {
        r.running = false;
        if (this.state === 'thrown' && (this.throw.base & 3) === r.from) this.events.push({ type: 'safe', base: r.from });
      }
    }
  }

  _checkOuts() {
    const h = this.holder;
    if (!h || this.outs >= 3) return;
    for (const r of this.runners) {
      if (!r.running || r.out || r.scored) continue;
      const bp = basePos(r.to);
      if (r.forced && hyp(h.x, h.z, bp.x, bp.z) < 1.0) this._out(r, 'force');
      else {
        const p = this.runnerPos(r);
        if (r.prog > 0.02 && hyp(h.x, h.z, p.x, p.z) < 1.1) this._out(r, 'tag');
      }
      if (this.outs >= 3) return;
    }
  }

  _out(r, kind) {
    // Tagging the batter before first base is a force for scoring purposes.
    if (kind === 'tag' && r.isBatter && r.to === 1) kind = 'force';
    r.out = true;
    r.running = false;
    this.outs++;
    this.outLog.push({ kind, id: r.id, isBatter: r.isBatter, base: r.to, t: this.t });
    const pos = r.from + r.prog;
    for (const o of this.runners) if (o.from + o.prog > pos) o.forced = false;
    this.events.push({ type: 'out', kind, base: r.to & 3 });
  }

  _checkEnd(dt) {
    if (this.endT >= 0) {
      this.endT -= dt;
      if (this.endT <= 0) this._finish();
      return;
    }
    if (this.outs >= 3) {
      this.endT = 0.55;
      return;
    }
    const anyRunning = this.runners.some((r) => r.running);
    if (this.hr) {
      if (!anyRunning) this.endT = 0.4;
      else if (this.hrLandT != null && this.t - this.hrLandT > 4.5) this.finishNow();
    } else if (this.state === 'held' && !anyRunning) {
      this.idleT += dt;
      if (this.idleT > 0.5) this._finish();
    } else this.idleT = 0;
    if (this.t > 32 && !this.over) this._finish();
  }

  // Cut the home-run trot short.
  finishNow() {
    if (this.over) return;
    if (this.hr) {
      for (const r of this.runners) {
        if (!r.scored) {
          r.scored = true;
          r.running = false;
          this.runLog.push({ id: r.id, t: this.t });
        }
      }
    }
    this._finish();
  }

  _finish() {
    if (this.over) return;
    this.over = true;
    const outsMade = this.outs - this.startOuts;
    let runs = this.runLog.length;
    if (this.outs >= 3 && this.outLog.length) {
      const last = this.outLog[this.outLog.length - 1];
      // No run counts when the third out is a fly ball or a force.
      runs = last.kind === 'tag' ? this.runLog.filter((x) => x.t <= last.t).length : 0;
    }
    const onBase = [];
    for (const r of this.runners) {
      if (r.out || r.scored) continue;
      let base = r.running && r.prog > 0.5 ? r.to : r.from;
      if (base >= 4 || base < 1) continue;
      while (onBase.some((o) => o.base === base) && base > 1) base--;
      onBase.push({ id: r.id, base });
    }
    const b = this.batter;
    const forcedOther = this.outLog.some((o) => !o.isBatter && o.kind === 'force');
    let desc, hit = false, bases = 0;
    if (this.hr) {
      desc = runs >= 4 ? 'GRAND SLAM' : 'HOME RUN';
      hit = true;
      bases = 4;
    } else if (this.caught) {
      const inf = !this.chaser.of;
      desc = this.la < 10 ? 'LINE OUT' : this.la > 48 || inf ? 'POP OUT' : 'FLY OUT';
      if (runs > 0) desc = 'SAC FLY';
      if (outsMade === 2) desc = 'DOUBLE PLAY';
    } else if (outsMade >= 3) desc = 'TRIPLE PLAY';
    else if (outsMade === 2) desc = 'DOUBLE PLAY';
    else if (b.out) {
      bases = Math.max(0, b.from);
      if (bases >= 1) {
        hit = true;
        desc = `${['', 'SINGLE', 'DOUBLE', 'TRIPLE'][bases]} — OUT AT ${['HOME', '', 'SECOND', 'THIRD'][b.to & 3]}`;
      } else desc = 'GROUND OUT';
    } else if (forcedOther) desc = "FIELDER'S CHOICE";
    else {
      bases = b.scored ? 4 : b.running && b.prog > 0.5 ? b.to : b.from;
      hit = true;
      desc = ['', 'SINGLE', 'DOUBLE', 'TRIPLE', 'INSIDE-THE-PARK HOME RUN'][bases] || 'SINGLE';
      if (outsMade === 1) desc += ' — RUNNER OUT';
    }
    this.result = { runs, outsMade, onBase, desc, hit, bases, hr: this.hr, batterOut: b.out };
  }
}
