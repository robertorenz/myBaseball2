// Field geometry, pitch catalogue, teams and difficulty tuning.
// Units are metres and seconds. Home plate is the origin, +Y is up and the
// field opens toward -Z (first base is on +X, third base on -X).

export const BASE_DIST = 27.432;
export const D = BASE_DIST / Math.SQRT2;

// Index 0 = home, 1 = first, 2 = second, 3 = third. Index 4 wraps to home.
export const BASES = [
  { x: 0, z: 0 },
  { x: D, z: -D },
  { x: 0, z: -2 * D },
  { x: -D, z: -D },
];
export const basePos = (i) => BASES[i & 3];

export const MOUND_Z = -18.44;
export const MOUND_R = 2.74;
export const MOUND_H = 0.25;
export const PLATE_Z = -0.22;
export const CATCH_Z = 1.05;
export const RELEASE = { x: -0.5, y: 1.95, z: -16.7 };
export const PLATE_DIST = PLATE_Z - RELEASE.z;

export const ZONE = { x0: -0.27, x1: 0.27, y0: 0.48, y1: 1.12 };
export const AIM = { x0: -0.62, x1: 0.62, y0: 0.12, y1: 1.5 };

export const WALL_H = 3;
export const FAIR = Math.PI / 4;
// Distance to the outfield fence for an angle measured from dead centre.
export const fenceR = (phi) => 99 + 23 * Math.cos(2 * phi);

export function moundHeight(x, z) {
  const d = Math.hypot(x, z - MOUND_Z);
  if (d >= MOUND_R) return 0;
  const k = d / MOUND_R;
  return MOUND_H * (1 - k * k) * (1 - k * k);
}

// Signed distance to the strike-zone edge: positive inside, negative outside.
export function zoneDist(x, y) {
  const dx = Math.min(x - ZONE.x0, ZONE.x1 - x);
  const dy = Math.min(y - ZONE.y0, ZONE.y1 - y);
  if (dx >= 0 && dy >= 0) return Math.min(dx, dy);
  if (dx < 0 && dy < 0) return -Math.hypot(dx, dy);
  return Math.min(dx, dy);
}

export const FIELD_POSITIONS = [
  { pos: 'P', x: 0, z: MOUND_Z, speed: 6.6, react: 0.5, of: false },
  { pos: 'C', x: 0, z: 1.35, speed: 6.2, react: 0.45, of: false },
  { pos: '1B', x: 17.2, z: -24.5, speed: 6.9, react: 0.27, of: false },
  { pos: '2B', x: 9.8, z: -38, speed: 7.3, react: 0.25, of: false },
  { pos: 'SS', x: -9.8, z: -38.5, speed: 7.4, react: 0.25, of: false },
  { pos: '3B', x: -17.2, z: -25, speed: 7.0, react: 0.25, of: false },
  { pos: 'LF', x: -40, z: -74, speed: 7.4, react: 0.36, of: true },
  { pos: 'CF', x: 0, z: -92, speed: 7.7, react: 0.36, of: true },
  { pos: 'RF', x: 40, z: -74, speed: 7.4, react: 0.36, of: true },
];

// bx/by: movement (m) added late in flight; lob: extra arc for slow pitches.
export const PITCHES = [
  { id: 'FB', name: 'Fastball', mph: 95, bx: -0.04, by: 0.07, lob: 0.0 },
  { id: 'CB', name: 'Curveball', mph: 79, bx: 0.11, by: -0.42, lob: 0.24 },
  { id: 'SL', name: 'Slider', mph: 86, bx: 0.3, by: -0.1, lob: 0.05 },
  { id: 'CH', name: 'Changeup', mph: 84, bx: -0.15, by: -0.22, lob: 0.08 },
];

// pitchTime: flight-time multiplier when the user bats (bigger = slower).
// W: timing half-window (s). Rc: bat contact radius (m).
// cpuScatter: CPU pitcher command (m). cpuContact / cpuChase: CPU hitters.
// userScatter: multiplier on the user's pitching error.
export const DIFFICULTY = {
  rookie: {
    label: 'Rookie', pitchTime: 1.8, W: 0.15, Rc: 0.215,
    cpuScatter: 0.1, cpuZone: 0.7, cpuContact: 0.74, cpuChase: 1.3, cpuPower: 0.9, userScatter: 0.8,
  },
  pro: {
    label: 'Pro', pitchTime: 1.5, W: 0.118, Rc: 0.17,
    cpuScatter: 0.075, cpuZone: 0.62, cpuContact: 0.8, cpuChase: 1.0, cpuPower: 1.0, userScatter: 1.0,
  },
  allstar: {
    label: 'All-Star', pitchTime: 1.25, W: 0.09, Rc: 0.13,
    cpuScatter: 0.055, cpuZone: 0.56, cpuContact: 0.85, cpuChase: 0.75, cpuPower: 1.08, userScatter: 1.15,
  },
};

export const USER_TEAM = {
  name: 'Harbor Herons', abbr: 'HBR',
  jersey: 0xf4f6f8, trim: 0x12305c, cap: 0x12305c, pants: 0xf4f6f8, css: '#1d4f91',
  lineup: [
    [7, 'D. Okafor'], [2, 'M. Reyes'], [24, 'T. Lindqvist'], [34, 'J. Castellano'], [11, 'R. Abara'],
    [5, 'K. Nakashima'], [18, 'P. Whitlock'], [9, 'A. Serrano'], [31, 'B. Hollis'],
  ],
};
export const CPU_TEAM = {
  name: 'Canyon Coyotes', abbr: 'CYN',
  jersey: 0xa8adb4, trim: 0xb3261e, cap: 0xb3261e, pants: 0xa8adb4, css: '#b3261e',
  lineup: [
    [1, 'L. Brandt'], [14, 'E. Okonkwo'], [27, 'S. Marchetti'], [44, 'G. Tolliver'], [8, 'H. Vasquez'],
    [22, 'N. Aldridge'], [16, 'C. Yamada'], [3, 'F. Dupree'], [39, 'W. Stroud'],
  ],
};
