// Batted-ball physics: drag, gravity, bounces, rolling and the outfield wall.
// The ball always advances in fixed steps so a prediction made at contact
// matches what the live ball does afterwards.
import { fenceR, WALL_H, FAIR } from '../constants.js';

export const BALL_R = 0.037;
export const BALL_DT = 1 / 120;
const G = 9.81;
const DRAG = 0.0041;
const ROLL_A = 2.5, ROLL_B = 0.22; // turf drag grows with speed

export function makeBall(x, y, z, vx, vy, vz) {
  return { x, y, z, vx, vy, vz, bounces: 0, rolling: false, stopped: false, homeRun: false, wallHit: false };
}

export function stepBall(b) {
  if (b.stopped) return;
  const dt = BALL_DT;
  if (b.rolling) {
    const sp = Math.hypot(b.vx, b.vz);
    const dec = (ROLL_A + ROLL_B * sp) * dt;
    if (sp <= dec + 0.2) {
      b.vx = b.vz = 0;
      b.stopped = true;
      return;
    }
    const k = (sp - dec) / sp;
    b.vx *= k;
    b.vz *= k;
    b.x += b.vx * dt;
    b.z += b.vz * dt;
  } else {
    const sp = Math.hypot(b.vx, b.vy, b.vz);
    const d = DRAG * sp;
    b.vx -= d * b.vx * dt;
    b.vy -= (G + d * b.vy) * dt;
    b.vz -= d * b.vz * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    if (b.y <= BALL_R && b.vy < 0 && !b.homeRun) {
      b.y = BALL_R;
      b.bounces++;
      const vn = -b.vy;
      const e = Math.max(0.25, Math.min(0.5, 0.52 - 0.012 * vn));
      // Friction impulse scales with how hard the ball hits the turf.
      const vh = Math.hypot(b.vx, b.vz);
      const loss = Math.min(vh * 0.8, 0.3 * (1 + e) * vn + 0.03 * vh);
      if (vh > 1e-6) {
        const k = (vh - loss) / vh;
        b.vx *= k;
        b.vz *= k;
      }
      if (vn * e < 1.1) {
        b.vy = 0;
        b.rolling = true;
      } else {
        b.vy = vn * e;
      }
    }
  }
  const r = Math.hypot(b.x, b.z);
  if (r > 60 && !b.homeRun) {
    const phi = Math.atan2(b.x, -b.z);
    if (Math.abs(phi) <= FAIR + 0.03) {
      const R = fenceR(phi) - 0.2;
      if (r >= R) {
        if (b.bounces === 0 && !b.wallHit && b.y > WALL_H) {
          b.homeRun = true;
        } else {
          const nx = b.x / r, nz = b.z / r;
          const vn = b.vx * nx + b.vz * nz;
          if (vn > 0) {
            b.vx -= 1.3 * vn * nx;
            b.vz -= 1.3 * vn * nz;
            b.vx *= 0.7;
            b.vz *= 0.7;
            b.wallHit = true;
          }
          b.x *= R / r;
          b.z *= R / r;
        }
      }
    }
  }
}

// Simulate the whole flight up front. Samples are 1/30 s apart.
export function predict(ball, maxT = 14) {
  const b = { ...ball };
  const samples = [];
  const steps = Math.round(maxT / BALL_DT);
  for (let i = 1; i <= steps; i++) {
    stepBall(b);
    if (b.homeRun) return { samples, homeRun: true };
    if (i % 4 === 0 || b.stopped) {
      samples.push({ t: i * BALL_DT, x: b.x, y: b.y, z: b.z, b: b.bounces, w: b.wallHit });
    }
    if (b.stopped) break;
  }
  return { samples, homeRun: false };
}
