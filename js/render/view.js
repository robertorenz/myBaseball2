// Turns the simulation state into a picture: cameras, players, ball, aiming
// aids. Nothing in here changes the game; it only reads it.
import * as THREE from 'three';
import { PLATE_Z, ZONE, AIM, MOUND_Z, basePos, moundHeight, CATCH_Z, PLATE_DIST } from '../constants.js';
import { pitchPos, WINDUP } from '../sim/game.js';
import { BALL_R } from '../sim/ball.js';
import { buildField, drawScoreboard } from './field.js';
import { Figure, POSE, teamMaterials, applyTeam, deliveryPose, swingPose } from './figures.js';

const CATCH_S = 1 + (CATCH_Z - PLATE_Z) / PLATE_DIST;
const AT_BAT = new Set(['prePitch', 'windup', 'pitch', 'afterPitch']);
const BOX = { x: -0.98, z: PLATE_Z - 0.06 };
const TRAIL = 9;
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

export class View {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 6000);
    this.camPos = v3(0, 40, 60);
    this.camLook = v3(0, 0, -40);
    this.fov = 45;
    this.mode = '';
    this.time = 0;
    this.orbit = 0.6;
    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(v3(0, 0, 1), -PLATE_Z);
    this.tmp = v3(0, 0, 0);
    this.tmpP = {};

    const park = buildField(this.scene, this.renderer);
    this.scoreboard = park.scoreboard;
    drawScoreboard(this.scoreboard, null);

    // Players.
    this.fieldMats = teamMaterials();
    this.batMats = teamMaterials();
    this.fielders = [];
    for (let i = 0; i < 9; i++) {
      const f = new Figure(this.fieldMats, { glove: true, skin: i });
      this.scene.add(f.root);
      this.fielders.push(f);
    }
    this.batterFig = new Figure(this.batMats, { glove: false, bat: true, skin: 2 });
    this.scene.add(this.batterFig.root);
    this.pool = [];
    for (let i = 0; i < 3; i++) {
      const f = new Figure(this.batMats, { glove: false, skin: i + 1 });
      f.root.visible = false;
      this.scene.add(f.root);
      this.pool.push(f);
    }
    this.assigned = new Map();
    this.swingT = null;
    this.swingH = 0.2;

    // Ball, its shadow and a short trail.
    const ballGeo = new THREE.SphereGeometry(BALL_R, 14, 10);
    this.ball = new THREE.Mesh(ballGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x555555 }));
    this.ball.visible = false;
    this.scene.add(this.ball);
    // Soft halo so the ball still reads against the crowd.
    const hc = document.createElement('canvas');
    hc.width = hc.height = 64;
    const hg = hc.getContext('2d'), grad = hg.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.28)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    hg.fillStyle = grad;
    hg.fillRect(0, 0, 64, 64);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(hc), transparent: true, depthWrite: false, fog: false }));
    this.halo.visible = false;
    this.scene.add(this.halo);
    this.trail = [];
    for (let i = 0; i < TRAIL; i++) {
      const m = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.32 * (1 - i / TRAIL), depthWrite: false }));
      m.visible = false;
      this.scene.add(m);
      this.trail.push(m);
    }
    this.history = [];
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(1, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.visible = false;
    this.ballShadow.renderOrder = 2;
    this.scene.add(this.ballShadow);

    // Where a fly ball is coming down.
    this.landing = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 40),
      new THREE.MeshBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    this.landing.rotation.x = -Math.PI / 2;
    this.landing.visible = false;
    this.landing.renderOrder = 3;
    this.scene.add(this.landing);

    // Strike zone and aiming aids, all on the plate plane.
    const overlay = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    this.aids = new THREE.Group();
    this.aids.position.z = PLATE_Z;
    this.scene.add(this.aids);
    const zw = ZONE.x1 - ZONE.x0, zh = ZONE.y1 - ZONE.y0, cx = (ZONE.x0 + ZONE.x1) / 2, cy = (ZONE.y0 + ZONE.y1) / 2;
    const bar = (w, h, x, y, parent, mat) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, 0);
      m.renderOrder = 10;
      parent.add(m);
      return m;
    };
    const zoneMat = overlay(0xffffff, 0.75), th = 0.011;
    this.zone = new THREE.Group();
    this.aids.add(this.zone);
    bar(zw + th, th, cx, ZONE.y0, this.zone, zoneMat);
    bar(zw + th, th, cx, ZONE.y1, this.zone, zoneMat);
    bar(th, zh, ZONE.x0, cy, this.zone, zoneMat);
    bar(th, zh, ZONE.x1, cy, this.zone, zoneMat);
    const thirds = overlay(0xffffff, 0.2);
    for (const k of [1 / 3, 2 / 3]) {
      bar(zw, th * 0.6, cx, ZONE.y0 + zh * k, this.zone, thirds);
      bar(th * 0.6, zh, ZONE.x0 + zw * k, cy, this.zone, thirds);
    }
    const ring = (r0, r1, mat) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 48), mat);
      m.renderOrder = 11;
      this.aids.add(m);
      return m;
    };
    this.pci = ring(0.93, 1, overlay(0xf2b705, 0.95));
    this.pciDot = ring(0, 0.09, overlay(0xf2b705, 0.9));
    this.reticle = ring(0.052, 0.07, overlay(0xffffff, 0.95));
    this.reticleDot = ring(0, 0.014, overlay(0xf2b705, 1));
    this.meter = ring(0.9, 1, overlay(0xf2b705, 0.95));
    this.marker = ring(0, 0.037, overlay(0xffffff, 0.95));
    this.marker.renderOrder = 12;

    // Home-run fireworks.
    this.bursts = [];
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  setTeams(game) {
    applyTeam(this.fieldMats, game.fieldingTeam);
    applyTeam(this.batMats, game.battingTeam);
    drawScoreboard(this.scoreboard, game);
  }

  onEvent(e, game) {
    if (e.type === 'swing') {
      this.swingT = 0;
      this.swingH = Math.min(0.62, Math.max(-0.12, e.py - 0.84));
    } else if (e.type === 'sides' || e.type === 'ready' || e.type === 'state' || e.type === 'runs' || e.type === 'gameOver') {
      if (e.type === 'sides') applyTeam(this.fieldMats, game.fieldingTeam), applyTeam(this.batMats, game.battingTeam);
      drawScoreboard(this.scoreboard, game);
    } else if (e.type === 'hrLand') this.fireworks();
  }

  // Screen point (-1..1) to a spot on the plate plane.
  aimFromPointer(nx, ny) {
    this.raycaster.setFromCamera({ x: nx, y: ny }, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.plane, this.tmp);
    if (!hit) return null;
    return {
      x: Math.min(AIM.x1, Math.max(AIM.x0, hit.x)),
      y: Math.min(AIM.y1, Math.max(AIM.y0, hit.y)),
    };
  }

  // Sign that maps "screen right" onto world X for the current camera.
  get screenRight() { return this.mode === 'pitch' ? -1 : 1; }

  // ---- per frame ---------------------------------------------------------

  update(game, dt, ui) {
    this.time += dt;
    const phase = game ? game.phase : 'menu';
    const atBat = game && AT_BAT.has(phase);
    let mode = 'orbit';
    if (game && phase !== 'over') {
      if (atBat || phase === 'foul' || phase === 'result') mode = game.userBatting ? 'bat' : 'pitch';
      if (phase === 'live' || (phase === 'result' && game.play)) mode = 'field';
      if (phase === 'switch') mode = 'wide';
    }
    if (game) {
      this._players(game, dt, mode);
      this._ball(game, dt);
      this._aids(game, ui, mode, atBat);
    }
    this._camera(game, dt, mode);
    this._fireworks(dt);
    this.renderer.render(this.scene, this.camera);
  }

  _camera(game, dt, mode) {
    const cut = mode !== this.mode;
    this.mode = mode;
    const pos = this.tmp, look = this._look || (this._look = v3(0, 0, 0));
    let fov = 45, rate = 5;
    if (mode === 'bat') {
      pos.set(0, 1.34, 3.55);
      look.set(0, -0.1, MOUND_Z);
      fov = 36;
    } else if (mode === 'pitch') {
      pos.set(-5.4, 5.7, -63);
      look.set(0.25, 1.0, PLATE_Z);
      fov = 4.7;
    } else if (mode === 'field') {
      let b = game.liveBall || (game.play && game.play.ball) || { x: 0, y: 0, z: -30 };
      const pl = game.play;
      if (pl && pl.hr && pl.hrLandT != null) {
        // Ball is in the seats: come back for the trot.
        const r = pl.batter.scored ? { x: 0, z: 0 } : pl.runnerPos(pl.batter);
        b = { x: r.x * 0.5, y: 1, z: r.z * 0.5 - 12 };
      }
      const d = Math.hypot(b.x, b.z);
      pos.set(b.x * 0.22, 15 + d * 0.15, 27 + d * 0.07);
      look.set(b.x, Math.min(b.y, 30) * 0.55, b.z);
      fov = Math.min(46, Math.max(19, 47 - d * 0.23));
      rate = 4.5;
    } else if (mode === 'wide') {
      pos.set(0, 33, 35);
      look.set(0, 0, -32);
      fov = 52;
    } else {
      this.orbit += dt * 0.07;
      pos.set(Math.sin(this.orbit) * 60, 30, -42 + Math.cos(this.orbit) * 60);
      look.set(0, 3, -42);
      fov = 56;
    }
    // Portrait and narrow windows need a wider lens to keep the action in frame.
    if (this.aspect < 1.5) fov = Math.min(fov * (1.5 / this.aspect), fov < 10 ? 14 : 75);
    if (cut) {
      this.camPos.copy(pos);
      this.camLook.copy(look);
      this.fov = fov;
    } else {
      const k = 1 - Math.exp(-rate * dt);
      this.camPos.lerp(pos, k);
      this.camLook.lerp(look, mode === 'field' ? 1 - Math.exp(-7 * dt) : k);
      this.fov += (fov - this.fov) * k;
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  _players(game, dt, mode) {
    const phase = game.phase, play = game.play;
    const atBat = AT_BAT.has(phase);

    // Defence.
    game.fielders.forEach((f, i) => {
      const fig = this.fielders[i];
      fig.groundY = moundHeight(f.x, f.z);
      fig.root.visible = !(f.pos === 'C' && mode === 'bat');
      let heading = f.heading;
      if (f.pos === 'P' && (atBat || phase === 'foul')) {
        heading = 0;
        if (phase === 'windup') fig.setPose(deliveryPose(game.phaseT / WINDUP), 24);
        else if ((phase === 'pitch' || phase === 'afterPitch') && game.pitch.t < 0.5) fig.setPose(POSE.follow, 20);
        else if (phase === 'prePitch') fig.setPose(POSE.set, 8);
        else fig.setPose(POSE.ready, 8);
      } else if (f.pos === 'C' && (atBat || phase === 'foul')) {
        heading = Math.PI;
        fig.setPose(POSE.squat, 10);
      } else if (f.moving) {
        fig.run(dt, f.speed);
      } else if (play && play.holder === f && !play.over) {
        fig.setPose(f.holdT > 0 && play.t - f.caughtAt > 0.12 ? POSE.cock : POSE.hold, 16);
      } else if (play && play.t - f.threwAt < 0.4) {
        fig.setPose(POSE.throwRelease, 26);
      } else if (play && play.chaser === f && play.state === 'flying' && !play.hr) {
        const near = Math.hypot(play.ball.x - f.x, play.ball.z - f.z) < 14;
        fig.setPose(near ? (play.ball.y > 1.3 ? POSE.reachUp : POSE.scoop) : POSE.ready, 12);
        heading = Math.atan2(play.ball.x - f.x, play.ball.z - f.z);
      } else if (atBat || phase === 'foul') {
        fig.setPose(phase === 'prePitch' && game.phaseT < 0.6 ? POSE.stand : POSE.ready, 6);
        heading = Math.atan2(-f.x, -f.z);
      } else fig.setPose(POSE.stand, 8);
      fig.place(f.x, f.z, heading);
      fig.update(dt);
    });

    // Offence.
    const seen = new Set();
    const bf = this.batterFig;
    let batterAtPlate = true;
    const figFor = (id) => {
      let fig = this.assigned.get(id);
      if (!fig) {
        fig = this.pool.find((p) => ![...this.assigned.values()].includes(p));
        if (!fig) return null;
        this.assigned.set(id, fig);
        fig.fresh = true;
      }
      seen.add(id);
      return fig;
    };
    if (play) {
      batterAtPlate = false;
      for (const r of play.runners) {
        const fig = r.isBatter ? bf : figFor(r.id);
        if (!fig) continue;
        if (r.out || r.scored) {
          fig.root.visible = false;
          continue;
        }
        fig.root.visible = true;
        const a = basePos(r.from), b = basePos(Math.min(4, r.running ? r.to : r.from + 1));
        const p = play.runnerPos(r);
        const heading = Math.atan2(b.x - a.x, b.z - a.z);
        if (r.isBatter && r.delay > 0) {
          this._swing(bf, dt);
          bf.place(BOX.x, BOX.z, Math.PI / 2);
        } else {
          if (r.isBatter) bf.bat.visible = false;
          if (r.running && r.delay <= 0) fig.run(dt, r.speed);
          else fig.setPose(POSE.stand, 10);
          fig.place(p.x, p.z, heading, fig.fresh);
        }
        fig.fresh = false;
        fig.groundY = 0;
        fig.update(dt);
      }
    } else {
      for (const r of game.onBase) {
        const fig = figFor(r.id);
        if (!fig) continue;
        const a = basePos(r.base), b = basePos(r.base + 1);
        const heading = Math.atan2(b.x - a.x, b.z - a.z);
        const leadOff = atBat ? 2.2 : 0;
        fig.root.visible = true;
        fig.setPose(atBat ? POSE.lead : POSE.stand, 6);
        // Runners take their lead facing the plate side of the infield.
        fig.place(a.x + Math.sin(heading) * leadOff, a.z + Math.cos(heading) * leadOff,
          atBat ? Math.atan2(-a.x, -a.z + MOUND_Z) : heading, fig.fresh);
        fig.fresh = false;
        fig.groundY = 0;
        fig.update(dt);
      }
    }
    for (const [id, fig] of this.assigned) {
      if (!seen.has(id)) {
        fig.root.visible = false;
        this.assigned.delete(id);
      }
    }
    if (batterAtPlate) {
      bf.root.visible = phase !== 'over';
      bf.bat.visible = true;
      bf.groundY = 0;
      bf.place(BOX.x, BOX.z, Math.PI / 2, phase === 'switch');
      if (this.swingT != null) this._swing(bf, dt);
      else bf.setPose(POSE.stance, 9);
      bf.update(dt);
    }
  }

  _swing(fig, dt) {
    if (this.swingT == null) {
      fig.setPose(POSE.stance, 9);
      return;
    }
    this.swingT += dt;
    fig.setPose(swingPose(Math.min(1, this.swingT / 0.3), this.swingH), 55);
    if (this.swingT > 0.85) this.swingT = null;
  }

  _ball(game, dt) {
    const phase = game.phase, p = game.pitch;
    let pos = null, live = false;
    if ((phase === 'pitch' || phase === 'afterPitch') && p) {
      const s = p.t / p.T;
      if (s <= CATCH_S) pos = pitchPos(p, s, this.tmpP);
    } else if (phase === 'foul') {
      pos = game.foul.ball;
      live = true;
    } else if (game.play && (phase === 'live' || phase === 'result')) {
      const b = game.play.ball;
      // Once a home run drops behind the wall it is in the seats.
      if (!(b.homeRun && b.y < 4)) pos = b;
      live = true;
    }
    if (!pos) {
      this.ball.visible = false;
      this.halo.visible = false;
      this.ballShadow.visible = false;
      this.landing.visible = false;
      for (const t of this.trail) t.visible = false;
      this.history.length = 0;
      return;
    }
    const cam = this.camera.position;
    const dist = Math.hypot(pos.x - cam.x, pos.y - cam.y, pos.z - cam.z);
    // Keep the ball a readable size on screen however far away it is.
    const want = dist * Math.tan((this.fov * Math.PI) / 360) * 0.0105;
    const scale = Math.max(1, want / BALL_R);
    this.ball.visible = true;
    this.ball.position.set(pos.x, pos.y, pos.z);
    this.ball.scale.setScalar(scale);
    this.halo.visible = live && scale > 1.5;
    this.halo.position.set(pos.x, pos.y, pos.z);
    this.halo.scale.setScalar(BALL_R * scale * 6);

    this.history.unshift({ x: pos.x, y: pos.y, z: pos.z });
    if (this.history.length > TRAIL * 2) this.history.length = TRAIL * 2;
    const moving = !game.play || game.play.state !== 'held';
    this.trail.forEach((t, i) => {
      const h = this.history[(i + 1) * 2 - 1];
      t.visible = !!h && moving;
      if (t.visible) {
        t.position.set(h.x, h.y, h.z);
        t.scale.setScalar(scale * (1 - (i / TRAIL) * 0.55));
      }
    });

    this.ballShadow.visible = live;
    if (live) {
      this.ballShadow.position.set(pos.x, 0.03, pos.z);
      this.ballShadow.scale.setScalar(BALL_R * scale * (1.3 + Math.min(1.2, pos.y * 0.04)));
      this.ballShadow.material.opacity = Math.max(0.14, 0.42 - pos.y * 0.008);
    }
    const play = game.play;
    const land = play && phase === 'live' && play.landing && play.state === 'flying' && play.ball.bounces === 0 && !play.hr;
    this.landing.visible = !!land;
    if (land) {
      const left = Math.max(0, play.landing.t - play.t);
      this.landing.position.set(play.landing.x, 0.04, play.landing.z);
      this.landing.scale.setScalar(1.4 + left * 1.1);
    }
  }

  _aids(game, ui, mode, atBat) {
    const show = atBat && (mode === 'bat' || mode === 'pitch');
    this.aids.visible = show;
    if (!show) return;
    const phase = game.phase, bat = mode === 'bat';
    const aim = ui.aim;
    this.pci.visible = this.pciDot.visible = bat;
    if (bat) {
      const rc = game.diff.Rc;
      this.pci.position.set(aim.x, aim.y, 0);
      this.pci.scale.setScalar(rc);
      this.pciDot.position.set(aim.x, aim.y, 0);
      this.pciDot.scale.setScalar(rc);
    }
    const aiming = !bat && (phase === 'prePitch' || phase === 'windup');
    this.reticle.visible = this.reticleDot.visible = aiming;
    this.meter.visible = false;
    if (aiming) {
      const t = phase === 'windup' && game.pending ? game.pending : aim;
      const x = t.tx != null ? t.tx : t.x, y = t.ty != null ? t.ty : t.y;
      this.reticle.position.set(x, y, 0);
      this.reticleDot.position.set(x, y, 0);
      if (phase === 'windup' && ui.meterR != null) {
        this.meter.visible = true;
        this.meter.position.set(x, y, 0);
        this.meter.scale.setScalar(Math.max(0.012, ui.meterR));
        this.meter.material.color.setHex(ui.meterLocked ? 0xffffff : 0xf2b705);
      }
    }
    const p = game.pitch;
    const crossed = p && (phase === 'afterPitch' || (phase === 'pitch' && p.t >= p.T));
    this.marker.visible = !!crossed;
    if (crossed) {
      this.marker.position.set(p.tx, p.ty, 0);
      this.marker.material.color.setHex(p.outcome === 'ball' ? 0x4fb3ff : 0xff5a4f);
    }
  }

  // ---- fireworks ---------------------------------------------------------

  fireworks() {
    const colors = [0xf2b705, 0xffffff, 0x4fb3ff, 0xff5a4f];
    for (let b = 0; b < 5; b++) {
      const n = 70, pos = new Float32Array(n * 3), vel = [];
      const ox = (Math.random() - 0.5) * 150, oy = 48 + Math.random() * 30, oz = -135 - Math.random() * 25;
      for (let i = 0; i < n; i++) {
        pos.set([ox, oy, oz], i * 3);
        const a = Math.random() * Math.PI * 2, e = Math.acos(2 * Math.random() - 1), s = 14 + Math.random() * 10;
        vel.push(Math.sin(e) * Math.cos(a) * s, Math.cos(e) * s, Math.sin(e) * Math.sin(a) * s);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: colors[b % colors.length], size: 1.6, transparent: true, depthWrite: false, fog: false }));
      pts.visible = false;
      this.scene.add(pts);
      this.bursts.push({ pts, vel, t: -b * 0.32 });
    }
  }

  _fireworks(dt) {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.t += dt;
      if (b.t < 0) continue;
      b.pts.visible = true;
      const a = b.pts.geometry.attributes.position;
      for (let k = 0; k < a.count; k++) {
        b.vel[k * 3 + 1] -= 6 * dt;
        a.setXYZ(k, a.getX(k) + b.vel[k * 3] * dt, a.getY(k) + b.vel[k * 3 + 1] * dt, a.getZ(k) + b.vel[k * 3 + 2] * dt);
      }
      a.needsUpdate = true;
      b.pts.material.opacity = Math.max(0, 1 - b.t / 1.9);
      if (b.t > 1.9) {
        this.scene.remove(b.pts);
        b.pts.geometry.dispose();
        b.pts.material.dispose();
        this.bursts.splice(i, 1);
      }
    }
  }
}
