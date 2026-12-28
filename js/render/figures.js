// Low-poly jointed ballplayers. A pose is a table of joint rotations; each
// figure eases toward its target pose every frame, so motion stays smooth
// without any keyframed animation files.
import * as THREE from 'three';

const SKIN = [0xe6b996, 0xc98f62, 0x8f5c3c, 0xf1cdaa, 0xa9714b];
const UP = 0.45, LOW = 0.47; // thigh, shin + shoe lengths

let GEO = null;
function geometries() {
  if (GEO) return GEO;
  const cap = (r, len, off) => {
    const g = new THREE.CapsuleGeometry(r, len, 3, 8);
    g.translate(0, off, 0);
    return g;
  };
  const bat = new THREE.CylinderGeometry(0.034, 0.017, 0.86, 10);
  bat.translate(0, 0.36, 0);
  GEO = {
    torso: new THREE.CapsuleGeometry(0.165, 0.27, 4, 12),
    belt: new THREE.CylinderGeometry(0.17, 0.17, 0.06, 12),
    head: new THREE.SphereGeometry(0.115, 14, 12),
    cap: new THREE.SphereGeometry(0.123, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    brim: new THREE.CylinderGeometry(0.105, 0.105, 0.014, 12, 1, false, -Math.PI / 2, Math.PI),
    upper: cap(0.052, 0.2, -0.15),
    fore: cap(0.043, 0.19, -0.14),
    hand: new THREE.SphereGeometry(0.055, 8, 6),
    glove: new THREE.SphereGeometry(0.105, 10, 8),
    thigh: cap(0.08, 0.29, -0.225),
    shin: cap(0.06, 0.3, -0.21),
    shoe: new THREE.BoxGeometry(0.1, 0.075, 0.26),
    bat,
    shadow: new THREE.CircleGeometry(0.46, 20),
  };
  return GEO;
}

let SHARED = null;
function sharedMats() {
  if (SHARED) return SHARED;
  SHARED = {
    skin: SKIN.map((c) => new THREE.MeshLambertMaterial({ color: c })),
    shoe: new THREE.MeshLambertMaterial({ color: 0x15181c }),
    glove: new THREE.MeshLambertMaterial({ color: 0x7a4a24 }),
    bat: new THREE.MeshLambertMaterial({ color: 0xc9a26b }),
    shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }),
  };
  return SHARED;
}

export function teamMaterials() {
  return {
    jersey: new THREE.MeshLambertMaterial({ color: 0xffffff }),
    trim: new THREE.MeshLambertMaterial({ color: 0x12305c }),
    cap: new THREE.MeshLambertMaterial({ color: 0x12305c }),
    pants: new THREE.MeshLambertMaterial({ color: 0xffffff }),
  };
}
export function applyTeam(mats, team) {
  mats.jersey.color.setHex(team.jersey);
  mats.trim.color.setHex(team.trim);
  mats.cap.color.setHex(team.cap);
  mats.pants.color.setHex(team.pants);
}

const JOINTS = ['torso', 'head', 'lSh', 'lEl', 'rSh', 'rEl', 'lHip', 'lKn', 'rHip', 'rKn', 'bat', 'batYaw'];
const ZERO = [0, 0, 0];

export class Figure {
  constructor(mats, { glove = true, bat = false, skin = 0 } = {}) {
    const g = geometries(), sm = sharedMats();
    const skinMat = sm.skin[skin % sm.skin.length];
    const mesh = (geo, mat, parent, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    const group = (parent, x = 0, y = 0, z = 0) => {
      const o = new THREE.Group();
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    };
    this.root = new THREE.Group();
    this.shadow = mesh(g.shadow, sm.shadow, this.root, 0, 0.02, 0);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 2;
    this.body = group(this.root, 0, UP + LOW, 0);
    const j = (this.j = {});

    j.torso = group(this.body);
    const t = mesh(g.torso, mats.jersey, j.torso, 0, 0.31, 0);
    t.scale.set(1.28, 1, 0.82);
    mesh(g.belt, mats.trim, j.torso, 0, 0.03, 0).scale.set(1.2, 1, 0.8);
    j.head = group(j.torso, 0, 0.64, 0);
    mesh(g.head, skinMat, j.head, 0, 0.1, 0);
    mesh(g.cap, mats.cap, j.head, 0, 0.125, 0);
    mesh(g.brim, mats.cap, j.head, 0, 0.13, 0.085);

    const arm = (side) => {
      const sh = group(j.torso, 0.25 * side, 0.52, 0);
      mesh(g.upper, mats.trim, sh);
      const el = group(sh, 0, -0.3, 0);
      mesh(g.fore, skinMat, el);
      mesh(g.hand, skinMat, el, 0, -0.29, 0);
      return [sh, el];
    };
    [j.lSh, j.lEl] = arm(1);
    [j.rSh, j.rEl] = arm(-1);
    this.glove = mesh(g.glove, sm.glove, j.lEl, 0, -0.32, 0.02);
    this.glove.scale.set(1, 1.2, 0.55);
    this.glove.visible = glove;

    j.batYaw = group(j.torso, -0.16, 0.5, 0.22);
    j.bat = group(j.batYaw);
    this.bat = mesh(g.bat, sm.bat, j.bat);
    this.bat.visible = bat;

    const leg = (side) => {
      const hip = group(this.body, 0.11 * side, 0, 0);
      mesh(g.thigh, mats.pants, hip);
      const kn = group(hip, 0, -UP, 0);
      mesh(g.shin, mats.trim, kn);
      mesh(g.shoe, sm.shoe, kn, 0, -0.43, 0.06);
      return [hip, kn];
    };
    [j.lHip, j.lKn] = leg(1);
    [j.rHip, j.rKn] = leg(-1);

    this.tgt = {};
    for (const n of JOINTS) this.tgt[n] = ZERO;
    this.batPos = [-0.16, 0.5, 0.22];
    this.x = 0;
    this.z = 0;
    this.groundY = 0;
    this.heading = 0;
    this.yaw = 0; // pose-driven twist added to the heading
    this.adv = 0; // pose-driven step forward
    this.bob = 0;
    this.rate = 14;
    this.runPhase = 0;
    this._yaw = 0;
    this._adv = 0;
  }

  setPose(p, rate = 14) {
    for (const n of JOINTS) this.tgt[n] = p[n] || ZERO;
    this.batPos = p.batPos || this.batPos;
    this.yaw = p.yaw || 0;
    this.adv = p.adv || 0;
    this.bob = 0;
    this.rate = rate;
  }

  place(x, z, heading, snap) {
    this.x = x;
    this.z = z;
    if (heading != null) {
      if (snap) this.root.rotation.y = heading + this._yaw;
      this.heading = heading;
    }
  }

  update(dt) {
    const k = 1 - Math.exp(-this.rate * dt);
    for (const n of JOINTS) {
      const r = this.j[n].rotation, t = this.tgt[n];
      r.x += (t[0] - r.x) * k;
      r.y += (t[1] - r.y) * k;
      r.z += (t[2] - r.z) * k;
    }
    const bp = this.j.batYaw.position;
    bp.x += (this.batPos[0] - bp.x) * k;
    bp.y += (this.batPos[1] - bp.y) * k;
    bp.z += (this.batPos[2] - bp.z) * k;
    this._yaw += (this.yaw - this._yaw) * k;
    this._adv += (this.adv - this._adv) * k;

    // Keep the lower foot on the ground whatever the legs are doing.
    const j = this.j;
    const leg = (h, kn) => UP * Math.cos(h.rotation.x) * Math.cos(h.rotation.z) + LOW * Math.cos(h.rotation.x + kn.rotation.x);
    this.body.position.y = Math.max(0.2, leg(j.lHip, j.lKn), leg(j.rHip, j.rKn)) + this.bob;

    // Turn toward the heading along the shortest arc.
    const want = this.heading + this._yaw;
    let d = want - this.root.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.root.rotation.y += d * (1 - Math.exp(-12 * dt));
    this.root.position.set(
      this.x + Math.sin(this.heading) * this._adv,
      this.groundY,
      this.z + Math.cos(this.heading) * this._adv,
    );
  }

  // Running cycle driven by distance covered.
  run(dt, speed = 7.5) {
    this.runPhase += dt * speed * 1.55;
    const s = Math.sin(this.runPhase), c = Math.cos(this.runPhase);
    this.setPose({
      torso: [0.22, 0, 0],
      lHip: [-s * 0.95, 0, 0], rHip: [s * 0.95, 0, 0],
      lKn: [0.25 + 0.95 * Math.max(0, c), 0, 0], rKn: [0.25 + 0.95 * Math.max(0, -c), 0, 0],
      lSh: [s * 0.85, 0, 0.1], rSh: [-s * 0.85, 0, -0.1],
      lEl: [-1.35, 0, 0], rEl: [-1.35, 0, 0],
    }, 30);
    this.bob = Math.abs(c) * 0.05;
  }
}

// ---- pose library ---------------------------------------------------------

export const POSE = {
  stand: { lSh: [0, 0, 0.1], rSh: [0, 0, -0.1], lEl: [-0.15, 0, 0], rEl: [-0.15, 0, 0] },
  lead: {
    torso: [0.3, 0, 0], lHip: [-0.5, 0, 0.25], rHip: [-0.5, 0, -0.25], lKn: [0.7, 0, 0], rKn: [0.7, 0, 0],
    lSh: [-0.5, 0, 0.2], rSh: [-0.5, 0, -0.2], lEl: [-0.4, 0, 0], rEl: [-0.4, 0, 0], head: [-0.25, 0, 0],
  },
  ready: {
    torso: [0.5, 0, 0], head: [-0.4, 0, 0], lHip: [-0.75, 0, 0.16], rHip: [-0.75, 0, -0.16],
    lKn: [1.0, 0, 0], rKn: [1.0, 0, 0], lSh: [-0.85, 0, 0.12], rSh: [-0.85, 0, -0.12], lEl: [-0.5, 0, 0], rEl: [-0.5, 0, 0],
  },
  squat: {
    torso: [0.32, 0, 0], head: [-0.25, 0, 0], lHip: [-1.9, 0, 0.5], rHip: [-1.9, 0, -0.5],
    lKn: [2.5, 0, 0], rKn: [2.5, 0, 0], lSh: [-1.25, 0, -0.1], lEl: [-0.35, 0, 0], rSh: [-0.2, 0, -0.1], rEl: [-1.6, 0, 0],
  },
  hold: { lSh: [-1.2, 0, -0.2], lEl: [-1.1, 0, 0], rSh: [-0.8, 0, 0.3], rEl: [-1.5, 0, 0], torso: [0.1, 0, 0] },
  cock: {
    torso: [-0.05, -0.5, 0], rSh: [0.5, 0, -1.6], rEl: [-1.5, 0, 0], lSh: [-1.2, 0, 0.3], lEl: [-0.4, 0, 0],
    lHip: [-0.6, 0, 0.1], lKn: [0.4, 0, 0], rHip: [0.35, 0, 0], rKn: [0.4, 0, 0],
  },
  throwRelease: {
    torso: [0.5, 0.45, 0], rSh: [-2.3, 0, -0.4], rEl: [-0.25, 0, 0], lSh: [0.2, 0, 0.3], lEl: [-1.8, 0, 0],
    lHip: [-0.7, 0, 0], lKn: [0.6, 0, 0], rHip: [0.6, 0, 0], rKn: [0.8, 0, 0],
  },
  reachUp: {
    head: [-0.6, 0, 0], lSh: [-2.75, 0, 0.15], lEl: [-0.2, 0, 0], rSh: [-0.6, 0, -0.3], rEl: [-0.9, 0, 0],
    lHip: [-0.15, 0, 0.1], rHip: [0.15, 0, -0.1], lKn: [0.2, 0, 0], rKn: [0.2, 0, 0],
  },
  scoop: {
    torso: [0.95, 0, 0], head: [-0.5, 0, 0], lHip: [-1.2, 0, 0.3], rHip: [-1.2, 0, -0.3], lKn: [1.7, 0, 0], rKn: [1.7, 0, 0],
    lSh: [-0.9, 0, -0.1], lEl: [-0.15, 0, 0], rSh: [-0.8, 0, 0.1], rEl: [-0.2, 0, 0],
  },
  // Pitcher delivery keyframes.
  set: {
    yaw: -1.25, lSh: [-0.75, 0, -0.55], lEl: [-1.75, 0, 0], rSh: [-0.75, 0, 0.55], rEl: [-1.75, 0, 0],
    lHip: [0, 0, 0.06], rHip: [0, 0, -0.06],
  },
  lift: {
    yaw: -1.45, torso: [-0.04, 0, 0], lSh: [-0.9, 0, -0.55], lEl: [-1.75, 0, 0], rSh: [-0.9, 0, 0.55], rEl: [-1.75, 0, 0],
    lHip: [-1.55, 0, 0], lKn: [1.75, 0, 0], rKn: [0.15, 0, 0], rHip: [-0.08, 0, 0],
  },
  stride: {
    yaw: -0.85, adv: 0.55, torso: [0.05, -0.3, 0], rSh: [0.55, 0, -1.65], rEl: [-1.5, 0, 0], lSh: [-1.25, 0, 0.35], lEl: [-0.35, 0, 0],
    lHip: [-0.95, 0, 0.25], lKn: [0.5, 0, 0], rHip: [0.5, 0, -0.1], rKn: [0.55, 0, 0],
  },
  release: {
    yaw: 0.05, adv: 1.0, torso: [0.55, 0.35, 0], rSh: [-2.35, 0, -0.45], rEl: [-0.2, 0, 0], lSh: [0.25, 0, 0.3], lEl: [-1.9, 0, 0],
    lHip: [-0.75, 0, 0.1], lKn: [0.6, 0, 0], rHip: [0.7, 0, 0], rKn: [0.7, 0, 0],
  },
  follow: {
    yaw: 0.35, adv: 1.05, torso: [0.9, 0.5, 0], rSh: [-0.55, 0, 0.75], rEl: [-0.3, 0, 0], lSh: [0.3, 0, 0.3], lEl: [-1.9, 0, 0],
    lHip: [-0.85, 0, 0.1], lKn: [0.75, 0, 0], rHip: [0.95, 0, -0.2], rKn: [1.3, 0, 0],
  },
  // Right-handed hitter.
  stance: {
    torso: [0.16, -0.35, 0], head: [0, 1.3, 0], lHip: [-0.22, 0, 0.3], rHip: [-0.22, 0, -0.3],
    lKn: [0.4, 0, 0], rKn: [0.4, 0, 0], rSh: [-1.0, 0, -0.25], rEl: [-2.0, 0, 0], lSh: [-1.35, 0, -0.85], lEl: [-1.25, 0, 0],
    bat: [-0.35, 0, 0.55], batYaw: [0, 0, 0], batPos: [-0.16, 0.5, 0.22],
  },
};

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function blendPose(a, b, t) {
  const out = {};
  for (const n of JOINTS) out[n] = mix(a[n] || ZERO, b[n] || ZERO, t);
  out.yaw = (a.yaw || 0) + ((b.yaw || 0) - (a.yaw || 0)) * t;
  out.adv = (a.adv || 0) + ((b.adv || 0) - (a.adv || 0)) * t;
  if (a.batPos && b.batPos) out.batPos = mix(a.batPos, b.batPos, t);
  return out;
}

// Pitcher delivery for u in [0, 1]; the ball leaves the hand at u = 1.
export function deliveryPose(u) {
  if (u < 0.4) return blendPose(POSE.set, POSE.lift, u / 0.4);
  if (u < 0.78) return blendPose(POSE.lift, POSE.stride, (u - 0.4) / 0.38);
  return blendPose(POSE.stride, POSE.release, Math.min(1, (u - 0.78) / 0.22));
}

// Swing for u in [0, 1]; contact is at u = 0.5. `h` is the bat height above
// the hips so the barrel passes through wherever the hitter aimed.
export function swingPose(u, h) {
  const e = u * u * (3 - 2 * u);
  const level = Math.min(1, u * 3.2);
  return {
    torso: [0.18, -0.35 + 2.35 * e, 0], head: [0, 1.3 - 1.5 * e, 0],
    lHip: [-0.3, 0, 0.34], rHip: [0.1 + 0.25 * e, 0, -0.28], lKn: [0.35, 0, 0], rKn: [0.4 + 0.5 * e, 0, 0],
    lSh: [-1.25, 0, -0.3], rSh: [-1.25, 0, 0.3], lEl: [-0.2, 0, 0], rEl: [-0.2, 0, 0],
    bat: [-0.35 + (Math.PI / 2 + 0.35) * level, 0, 0.55 * (1 - level)],
    batYaw: [0, -1.35 + 1.9 * u, 0],
    batPos: [-0.16 + 0.16 * level, 0.5 + (h - 0.5) * level, 0.22 + 0.3 * level],
  };
}
