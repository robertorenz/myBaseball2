// The ballpark: turf texture, walls, stands, scoreboard, sky.
import * as THREE from 'three';
import { BASES, D, MOUND_Z, MOUND_R, MOUND_H, WALL_H, fenceR, PLATE_Z } from '../constants.js';

const C = {
  grassA: '#3d8a3a', grassB: '#46973f', dirt: '#b17b4f', dirtDark: '#9c6a42', track: '#a57349',
  concrete: '#565c63', line: '#f5f5f0', wallOf: 0x1c4a39, wallIf: 0x15304f, steel: 0x2b333d,
};

const GROUND = { size: 260, cx: 0, cz: -48 };

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Park outline, starting at the left-field foul pole and running along the
// fence to the right-field pole, then back around behind home plate.
export function boundary() {
  const pts = [];
  for (let d = -45; d <= 45; d += 3) {
    const phi = (d * Math.PI) / 180, R = fenceR(phi);
    pts.push({ x: R * Math.sin(phi), z: -R * Math.cos(phi), of: true });
  }
  const side = [[58.5, -53], [47, -36], [35.5, -19], [24, -2], [21, 8], [13.5, 15.5]];
  for (const [x, z] of side) pts.push({ x, z, of: false });
  pts.push({ x: 0, z: 19.5, of: false });
  for (let i = side.length - 1; i >= 0; i--) pts.push({ x: -side[i][0], z: side[i][1], of: false });
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], p = pts[i];
    let nx = b.z - a.z, nz = -(b.x - a.x);
    const l = Math.hypot(nx, nz);
    nx /= l;
    nz /= l;
    if (nx * p.x + nz * (p.z + 45) < 0) {
      nx = -nx;
      nz = -nz;
    }
    p.nx = nx;
    p.nz = nz;
  }
  return pts;
}

function groundTexture(pts, renderer) {
  const S = 4096, c = canvas(S, S), g = c.getContext('2d');
  const k = S / GROUND.size;
  const ox = GROUND.size / 2 - GROUND.cx, oz = GROUND.size / 2 - GROUND.cz;
  g.fillStyle = C.concrete;
  g.fillRect(0, 0, S, S);
  g.setTransform(k, 0, 0, k, ox * k, oz * k);

  const outline = () => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)));
    g.closePath();
  };
  const stripes = () => {
    g.fillStyle = C.grassA;
    g.fillRect(-140, -190, 280, 280);
    g.fillStyle = C.grassB;
    g.save();
    g.rotate(Math.PI / 4);
    for (let i = -40; i < 40; i += 2) g.fillRect(i * 5.5, -300, 5.5, 600);
    g.restore();
    g.globalAlpha = 0.22;
    g.fillStyle = '#2f7a31';
    g.save();
    g.rotate(-Math.PI / 4);
    for (let i = -40; i < 40; i += 2) g.fillRect(i * 5.5, -300, 5.5, 600);
    g.restore();
    g.globalAlpha = 1;
  };

  // Grass everywhere inside the walls, with a warning track along them.
  g.save();
  outline();
  g.clip();
  stripes();
  g.lineWidth = 9.5;
  g.strokeStyle = C.track;
  g.lineJoin = 'round';
  outline();
  g.stroke();
  g.restore();

  // Infield skin.
  g.save();
  g.beginPath();
  g.moveTo(0, 4.4);
  g.lineTo(220, -215.6);
  g.lineTo(-220, -215.6);
  g.closePath();
  g.clip();
  g.fillStyle = C.dirt;
  g.beginPath();
  g.arc(0, MOUND_Z, 29, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.fillStyle = C.dirt;
  g.beginPath();
  g.arc(0, 0, 4, 0, Math.PI * 2);
  g.fill();

  // Infield grass.
  const inset = 2.7;
  g.save();
  g.beginPath();
  g.moveTo(0, -inset);
  g.lineTo(D - inset, -D);
  g.lineTo(0, -2 * D + inset);
  g.lineTo(-(D - inset), -D);
  g.closePath();
  g.clip();
  stripes();
  g.restore();
  g.fillStyle = C.dirt;
  for (const b of BASES) {
    g.beginPath();
    g.arc(b.x, b.z, b === BASES[0] ? 4 : 3.6, 0, Math.PI * 2);
    g.fill();
  }
  g.beginPath();
  g.arc(0, MOUND_Z, MOUND_R, 0, Math.PI * 2);
  g.fill();

  // Chalk.
  g.strokeStyle = C.line;
  g.lineWidth = 0.13;
  g.lineCap = 'butt';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(s * 1.2, -1.2);
    g.lineTo(s * 70, -70);
    g.stroke();
  }

  // Speckle so large flat areas do not look painted.
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (let i = 0; i < 90000; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 1 + Math.random() * 2.5;
    g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.045)';
    g.fillRect(x, y, r, r);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

// High-resolution patch around the plate, where the batting camera sits.
function plateTexture(renderer) {
  const S = 1024, W = 9, c = canvas(S, S), g = c.getContext('2d');
  const k = S / W;
  g.setTransform(k, 0, 0, k, S / 2, S / 2);
  const grad = g.createRadialGradient(0, 0, 3.3, 0, 0, 4.05);
  grad.addColorStop(0, C.dirt);
  grad.addColorStop(1, 'rgba(177,123,79,0)');
  g.fillStyle = grad;
  g.fillRect(-W / 2, -W / 2, W, W);
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    if (Math.hypot(x - S / 2, y - S / 2) > 3.6 * k) continue;
    g.fillStyle = Math.random() < 0.5 ? 'rgba(60,35,15,0.10)' : 'rgba(255,225,190,0.09)';
    g.fillRect(x, y, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  g.setTransform(k, 0, 0, k, S / 2, S / 2);
  g.strokeStyle = C.line;
  g.lineWidth = 0.075;
  // Batter's boxes and catcher's box.
  for (const s of [-1, 1]) g.strokeRect(s === 1 ? 0.37 : -1.59, PLATE_Z - 0.915, 1.22, 1.83);
  g.beginPath();
  g.moveTo(-0.55, PLATE_Z + 0.915);
  g.lineTo(-0.55, 2.4);
  g.lineTo(0.55, 2.4);
  g.lineTo(0.55, PLATE_Z + 0.915);
  g.stroke();
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(s * 1.75, -1.75);
    g.lineTo(s * 4.5, -4.5);
    g.stroke();
  }
  // Home plate.
  g.fillStyle = '#fbfbf7';
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0.216, -0.216);
  g.lineTo(0.216, -0.432);
  g.lineTo(-0.216, -0.432);
  g.lineTo(-0.216, -0.216);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(30,30,30,0.55)';
  g.lineWidth = 0.018;
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function crowdTexture() {
  const W = 1024, H = 512, c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#27313d';
  g.fillRect(0, 0, W, H);
  const shirts = ['#e9edf1', '#1d4f91', '#b3261e', '#f2b705', '#2f8f5b', '#d9dde2', '#1b2a41', '#e07b39', '#7fb4e0', '#f4f6f8'];
  const skin = ['#e6b996', '#c98f62', '#8f5c3c', '#f1cdaa'];
  const rows = 22, rh = H / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    g.fillStyle = r % 2 ? '#222b36' : '#2b3644';
    g.fillRect(0, y, W, rh);
    g.fillStyle = '#1a222c';
    g.fillRect(0, y + rh - 3, W, 3);
    for (let x = 4 + (r % 2) * 7; x < W - 6; x += 14) {
      if (Math.random() < 0.13) continue;
      const jx = x + (Math.random() - 0.5) * 3;
      g.fillStyle = shirts[Math.floor(Math.random() * shirts.length)];
      g.fillRect(jx - 4.5, y + rh * 0.42, 9, rh * 0.5);
      g.fillStyle = skin[Math.floor(Math.random() * skin.length)];
      g.beginPath();
      g.arc(jx, y + rh * 0.3, 3.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Aisles.
  g.fillStyle = '#4a545f';
  for (let x = 0; x < W; x += 256) g.fillRect(x, 0, 10, H);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function wallTexture() {
  const W = 2048, H = 64, c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#1c4a39';
  g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  for (let x = 0; x < W; x += 64) g.fillRect(x, 0, 2, H);
  g.fillStyle = '#f2b705';
  g.fillRect(0, 0, W, 5);
  g.fillStyle = '#f4f6f8';
  g.font = '700 40px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  [[0.035, '325'], [0.25, '378'], [0.5, '400'], [0.75, '378'], [0.965, '325']].forEach(([u, s]) => g.fillText(s, u * W, 37));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Builds a ribbon of quads between two rings of points.
function ribbon(inner, outer, closed, uScale) {
  const pos = [], uv = [];
  const n = inner.length, m = closed ? n : n - 1;
  let u = 0;
  for (let i = 0; i < m; i++) {
    const a = inner[i], b = inner[(i + 1) % n], c = outer[(i + 1) % n], d = outer[i];
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const u2 = uScale ? u + len / uScale : (i + 1) / m;
    const u1 = uScale ? u : i / m;
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(u1, 0, u2, 0, u2, 1, u1, 0, u2, 1, u1, 1);
    u = u2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export function buildField(scene, renderer) {
  const pts = boundary();
  const lambert = (o) => new THREE.MeshLambertMaterial(o);
  const add = (geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  };

  // ---- ground ----
  const land = add(new THREE.CircleGeometry(2200, 48), lambert({ color: 0x7c9a6a }), 0, -0.06, 0);
  land.rotation.x = -Math.PI / 2;

  // A hazy skyline beyond the park, drawn as one instanced mesh.
  const towers = 120;
  const city = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lambert({ color: 0xffffff }), towers);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), tint = new THREE.Color();
  for (let i = 0; i < towers; i++) {
    const a = Math.random() * Math.PI * 2, r = 330 + Math.random() * 520;
    const h = 22 + Math.random() * Math.random() * 150;
    sc.set(20 + Math.random() * 34, h, 20 + Math.random() * 34);
    ps.set(Math.sin(a) * r, h / 2, -45 + Math.cos(a) * r);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI);
    city.setMatrixAt(i, m4.compose(ps, q, sc));
    city.setColorAt(i, tint.setHSL(0.58, 0.12 + Math.random() * 0.1, 0.5 + Math.random() * 0.22));
  }
  scene.add(city);
  const ground = add(new THREE.PlaneGeometry(GROUND.size, GROUND.size), lambert({ map: groundTexture(pts, renderer) }), GROUND.cx, 0, GROUND.cz);
  ground.rotation.x = -Math.PI / 2;
  const plate = add(new THREE.PlaneGeometry(9, 9),
    new THREE.MeshLambertMaterial({ map: plateTexture(renderer), transparent: true, depthWrite: false }), 0, 0.012, 0);
  plate.rotation.x = -Math.PI / 2;
  plate.renderOrder = 1;

  const moundProfile = [];
  for (let i = 0; i <= 10; i++) {
    const k = i / 10;
    moundProfile.push(new THREE.Vector2(k * MOUND_R, MOUND_H * (1 - k * k) * (1 - k * k)));
  }
  add(new THREE.LatheGeometry(moundProfile, 32), lambert({ color: 0xb17b4f }), 0, 0.005, MOUND_Z);
  add(new THREE.BoxGeometry(0.61, 0.05, 0.15), lambert({ color: 0xfbfbf7 }), 0, MOUND_H + 0.01, MOUND_Z);
  const baseGeo = new THREE.BoxGeometry(0.4, 0.09, 0.4), white = lambert({ color: 0xfbfbf7 });
  for (let i = 1; i <= 3; i++) add(baseGeo, white, BASES[i].x, 0.045, BASES[i].z).rotation.y = Math.PI / 4;

  // ---- walls ----
  const ofPts = pts.filter((p) => p.of), ifPts = pts.filter((p) => !p.of);
  const ring = (list, y, out = 0, rise = 0) => list.map((p) => [p.x + p.nx * out, y + rise, p.z + p.nz * out]);
  add(ribbon(ring(ofPts, 0), ring(ofPts, WALL_H), false), lambert({ map: wallTexture(), side: THREE.DoubleSide }));
  const ifLoop = [ofPts[ofPts.length - 1], ...ifPts, ofPts[0]];
  add(ribbon(ring(ifLoop, 0), ring(ifLoop, 1.5), false), lambert({ color: C.wallIf, side: THREE.DoubleSide }));
  // Backstop netting posts and a low rail so the wall reads at a distance.
  add(ribbon(ring(ifLoop, 1.5), ring(ifLoop, 1.62), false), lambert({ color: 0xdfe5ea, side: THREE.DoubleSide }));

  // ---- stands ----
  const crowd = crowdTexture();
  const seatMat = lambert({ map: crowd, side: THREE.DoubleSide });
  const steel = lambert({ color: C.steel, side: THREE.DoubleSide });
  const tier = (list, y0, d0, d1, rise, closed) => {
    const inner = list.map((p) => [p.x + p.nx * d0, y0, p.z + p.nz * d0]);
    const outer = list.map((p) => [p.x + p.nx * d1, y0 + rise, p.z + p.nz * d1]);
    add(ribbon(inner, outer, closed, 26), seatMat);
    return outer;
  };
  // Outfield bleachers.
  const ofTop = tier(ofPts, WALL_H + 0.4, 0.6, 22, 11, false);
  add(ribbon(ofTop, ofTop.map((p) => [p[0], 0, p[2]]), false), steel);
  // Lower bowl and upper deck around the infield.
  const lowTop = tier(ifLoop, 1.7, 0.4, 24, 11, false);
  const facade = lowTop.map((p) => [p[0], p[1] + 5.5, p[2]]);
  add(ribbon(lowTop, facade, false), lambert({ color: 0x1b2a41, side: THREE.DoubleSide }));
  const upInner = ifLoop.map((p) => [p.x + p.nx * 20, 18.2, p.z + p.nz * 20]);
  const upOuter = ifLoop.map((p) => [p.x + p.nx * 40, 33, p.z + p.nz * 40]);
  add(ribbon(upInner, upOuter, false, 26), seatMat);
  add(ribbon(upOuter, upOuter.map((p) => [p[0], 0, p[2]]), false), steel);
  add(ribbon(upInner, upInner.map((p) => [p[0], p[1] - 2.2, p[2]]), false), lambert({ color: 0xe9edf1, side: THREE.DoubleSide }));
  // Roof.
  const roofIn = ifLoop.map((p) => [p.x + p.nx * 26, 39.5, p.z + p.nz * 26]);
  const roofOut = ifLoop.map((p) => [p.x + p.nx * 41, 37.5, p.z + p.nz * 41]);
  add(ribbon(roofIn, roofOut, false), lambert({ color: 0xdfe5ea, side: THREE.DoubleSide }));
  add(ribbon(roofOut, upOuter, false), steel);

  // Batter's eye in dead centre.
  const eye = add(new THREE.BoxGeometry(44, 20, 5), lambert({ color: 0x143326 }), 0, 10, -(fenceR(0) + 5));
  eye.renderOrder = 0;

  // Foul poles.
  const poleGeo = new THREE.CylinderGeometry(0.16, 0.16, 15, 8), yellow = lambert({ color: 0xf2b705 });
  for (const s of [-1, 1]) add(poleGeo, yellow, s * 70, 7.5, -70);

  // Dugouts.
  for (const s of [-1, 1]) {
    const a = { x: 24, z: -2 }, b = { x: 35.5, z: -19 };
    const mx = (a.x + b.x) / 2 - 1.4, mz = (a.z + b.z) / 2 - 1.0;
    const ang = Math.atan2(b.x - a.x, b.z - a.z);
    const box = add(new THREE.BoxGeometry(2.6, 1.3, 15), lambert({ color: 0x10202f }), s * mx, 0.65, mz);
    box.rotation.y = s * ang;
    const roof = add(new THREE.BoxGeometry(3.4, 0.22, 16), lambert({ color: 0x1d4f91 }), s * mx, 2.35, mz);
    roof.rotation.y = s * ang;
  }

  // Light towers.
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff6d8 });
  for (const [x, z] of [[-78, 22], [78, 22], [-118, -62], [118, -62], [-62, -150], [62, -150]]) {
    add(new THREE.CylinderGeometry(0.7, 1.0, 54, 8), lambert({ color: C.steel }), x, 27, z);
    const bank = add(new THREE.BoxGeometry(15, 7, 1.2), lambert({ color: 0x20262e }), x, 56, z);
    bank.lookAt(0, 10, -45);
    const lamps = add(new THREE.PlaneGeometry(13.6, 5.8), lampMat, x, 56, z);
    lamps.lookAt(0, 10, -45);
    lamps.translateZ(0.7);
  }

  // ---- scoreboard ----
  const sbCanvas = canvas(1024, 448);
  const sbTex = new THREE.CanvasTexture(sbCanvas);
  sbTex.colorSpace = THREE.SRGBColorSpace;
  sbTex.anisotropy = 8;
  const sbPhi = (-27 * Math.PI) / 180, sbR = fenceR(sbPhi) + 27;
  const sb = new THREE.Group();
  sb.position.set(sbR * Math.sin(sbPhi), 27, -sbR * Math.cos(sbPhi));
  sb.lookAt(0, 12, -20);
  scene.add(sb);
  sb.add(new THREE.Mesh(new THREE.BoxGeometry(44, 20.5, 2), lambert({ color: 0x10202f })));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(42, 18.4), new THREE.MeshBasicMaterial({ map: sbTex }));
  face.position.z = 1.05;
  sb.add(face);
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(1.6, 26, 1.6), lambert({ color: C.steel }));
    leg.position.set(s * 16, -18, -0.6);
    sb.add(leg);
  }

  // ---- sky ----
  const skyGeo = new THREE.SphereGeometry(2400, 32, 16);
  const col = [], top = new THREE.Color(0x2f72bd), mid = new THREE.Color(0x8fc1ea), hor = new THREE.Color(0xdcecf7), tmp = new THREE.Color();
  const sp = skyGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const h = Math.max(0, sp.getY(i) / 2400);
    if (h < 0.18) tmp.lerpColors(hor, mid, h / 0.18);
    else tmp.lerpColors(mid, top, Math.min(1, (h - 0.18) / 0.6));
    col.push(tmp.r, tmp.g, tmp.b);
  }
  skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));

  const cc = canvas(256, 128), cg = cc.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const x = 50 + Math.random() * 156, y = 50 + Math.random() * 34, r = 22 + Math.random() * 26;
    const gr = cg.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.85)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    cg.fillStyle = gr;
    cg.fillRect(0, 0, 256, 128);
  }
  const cloudMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cc), transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
  const clouds = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3, r = 1500 + Math.random() * 500;
    const m = add(new THREE.PlaneGeometry(520 + Math.random() * 380, 190 + Math.random() * 110), cloudMat,
      Math.sin(a) * r, 330 + Math.random() * 420, Math.cos(a) * r);
    m.lookAt(0, 0, 0);
    clouds.push(m);
  }

  // ---- lights ----
  scene.add(new THREE.HemisphereLight(0xdcecf7, 0x5a6b4a, 1.35));
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.9);
  sun.position.set(-120, 220, 90);
  scene.add(sun);
  scene.fog = new THREE.Fog(0xdcecf7, 380, 1700);

  return { scoreboard: { canvas: sbCanvas, texture: sbTex } };
}

// Redraws the outfield scoreboard from the game state.
export function drawScoreboard(sb, game) {
  const c = sb.canvas, g = c.getContext('2d'), W = c.width, H = c.height;
  g.fillStyle = '#0b1726';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#12233a';
  g.fillRect(0, 0, W, 84);
  g.fillStyle = '#f2b705';
  g.fillRect(0, 84, W, 5);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = '#f4f6f8';
  g.font = '800 46px "Segoe UI", Arial, sans-serif';
  g.fillText('HARBOR PARK', 34, 44);
  g.textAlign = 'right';
  g.font = '600 30px "Segoe UI", Arial, sans-serif';
  g.fillStyle = '#9fb3c8';
  if (game) {
    const state = game.phase === 'over' ? 'FINAL' : `${game.half === 0 ? 'TOP' : 'BOT'} ${game.inning}`;
    g.fillText(state, W - 34, 44);
  } else g.fillText('myBaseball2', W - 34, 44);
  if (!game) {
    g.textAlign = 'center';
    g.fillStyle = '#f4f6f8';
    g.font = '800 92px "Segoe UI", Arial, sans-serif';
    g.fillText('PLAY BALL', W / 2, 250);
    sb.texture.needsUpdate = true;
    return;
  }
  const cols = Math.max(9, game.line[0].length), first = Math.max(0, cols - 9);
  const x0 = 250, cw = 62, rowY = [220, 318];
  g.font = '600 26px "Segoe UI", Arial, sans-serif';
  g.fillStyle = '#9fb3c8';
  g.textAlign = 'center';
  for (let i = 0; i < 9; i++) g.fillText(String(first + i + 1), x0 + cw * i + cw / 2, 136);
  g.fillStyle = '#f2b705';
  g.fillText('R', x0 + cw * 9 + 60, 136);
  g.fillText('H', x0 + cw * 9 + 138, 136);
  for (let t = 0; t < 2; t++) {
    const y = rowY[t], team = game.teams[t];
    g.fillStyle = team.css;
    g.fillRect(28, y - 34, 10, 68);
    g.textAlign = 'left';
    g.fillStyle = '#f4f6f8';
    g.font = '800 50px "Segoe UI", Arial, sans-serif';
    g.fillText(team.abbr, 54, y);
    g.textAlign = 'center';
    g.font = '700 40px "Segoe UI", Arial, sans-serif';
    for (let i = 0; i < 9; i++) {
      const v = game.line[t][first + i];
      const x = x0 + cw * i;
      g.fillStyle = '#12233a';
      g.fillRect(x + 4, y - 30, cw - 8, 60);
      if (v != null) {
        g.fillStyle = '#f4f6f8';
        g.fillText(String(v), x + cw / 2, y + 2);
      }
    }
    g.fillStyle = '#f2b705';
    g.font = '800 50px "Segoe UI", Arial, sans-serif';
    g.fillText(String(game.score[t]), x0 + cw * 9 + 60, y + 2);
    g.fillStyle = '#f4f6f8';
    g.fillText(String(game.hits[t]), x0 + cw * 9 + 138, y + 2);
  }
  g.font = '600 28px "Segoe UI", Arial, sans-serif';
  g.fillStyle = '#9fb3c8';
  g.textAlign = 'left';
  g.fillText(`BALL ${game.balls}   STRIKE ${game.strikes}   OUT ${Math.min(game.outs, 3)}`, 54, 404);
  sb.texture.needsUpdate = true;
}
