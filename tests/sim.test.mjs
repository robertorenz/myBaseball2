// Headless soak test: plays full games with a scripted "user" and checks the
// rules engine never stalls or produces an impossible state.
//   node tests/sim.test.mjs [games] [difficulty]
import { Game, SWING_T } from '../js/sim/game.js';
import { ZONE } from '../js/constants.js';
import { makeRng } from '../js/sim/rng.js';

const GAMES = Number(process.argv[2] || 150);
const DIFFS = process.argv[3] ? [process.argv[3]] : ['rookie', 'pro', 'allstar'];
const DT = 1 / 60;
let failures = 0;
const fail = (msg) => { failures++; console.error('FAIL:', msg); };

function playGame(seed, difficulty, userHome) {
  const g = new Game({ innings: 9, difficulty, userHome, seed });
  const bot = makeRng(seed * 7 + 1);
  const st = { pa: [0, 0], results: {}, playT: 0, plays: 0, maxPlayT: 0 };
  let plan = null, steps = 0, lastPhase = '', phaseSteps = 0;
  while (g.phase !== 'over') {
    if (++steps > 60 * 60 * 90) { fail(`game ${seed} did not finish (phase ${g.phase})`); break; }
    if (g.phase === lastPhase) {
      if (++phaseSteps > 60 * 45) { fail(`game ${seed} stuck in ${g.phase}`); break; }
    } else { lastPhase = g.phase; phaseSteps = 0; }

    if (g.userBatting) {
      if (g.phase === 'pitch') {
        const p = g.pitch;
        if (!plan) {
          const near = p.tx > ZONE.x0 - 0.1 && p.tx < ZONE.x1 + 0.1 && p.ty > ZONE.y0 - 0.1 && p.ty < ZONE.y1 + 0.1;
          plan = { swing: bot() < (near ? 0.72 : 0.12), at: p.T - SWING_T + bot.gauss() * 0.05,
            px: p.tx + bot.gauss() * 0.07, py: p.ty + bot.gauss() * 0.07 };
        }
        if (plan.swing && !p.swing && p.t >= plan.at) g.swing(plan.px, plan.py);
      } else plan = null;
    } else if (g.phase === 'prePitch' && g.phaseT > 0.6) {
      const out = bot() < 0.38;
      const tx = bot.range(ZONE.x0, ZONE.x1) * (out ? 1.6 : 0.9);
      const ty = out ? bot.range(0.25, 0.5) : bot.range(ZONE.y0 + 0.05, ZONE.y1 - 0.05);
      g.beginWindup(Math.floor(bot() * 4), tx, ty);
    } else if (g.phase === 'windup' && g.pending && g.pending.err == null && g.phaseT > 0.5) {
      g.setAccuracy(Math.abs(bot.gauss()) * 0.25);
    }

    const before = g.phase;
    g.update(DT);
    if (before === 'live' && g.phase !== 'live') {
      const r = g.play ? g.play.result : null;
      if (r) {
        st.results[r.desc.split(' — ')[0]] = (st.results[r.desc.split(' — ')[0]] || 0) + 1;
        st.playT += g.play.t; st.plays++; st.maxPlayT = Math.max(st.maxPlayT, g.play.t);
      }
    }
    for (const e of g.events) {
      if (e.type === 'banner' && ['STRIKEOUT', 'WALK'].includes(e.text)) st.results[e.text] = (st.results[e.text] || 0) + 1;
    }
    g.events.length = 0;

    // Invariants.
    if (g.outs > 3 || g.outs < 0) fail(`outs=${g.outs}`);
    if (g.balls > 4 || g.strikes > 3) fail(`count ${g.balls}-${g.strikes}`);
    const bases = g.onBase.map((r) => r.base);
    if (new Set(bases).size !== bases.length) fail(`two runners on one base: ${bases}`);
    if (bases.some((b) => b < 1 || b > 3)) fail(`bad base: ${bases}`);
    if (g.liveBall && !Number.isFinite(g.liveBall.x + g.liveBall.y + g.liveBall.z)) fail('ball is NaN');
    for (const f of g.fielders) if (!Number.isFinite(f.x + f.z)) fail(`fielder ${f.pos} NaN`);
    if (failures > 5) break;
  }
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  for (const t of [0, 1]) if (sum(g.line[t]) !== g.score[t]) fail(`line score mismatch team ${t}`);
  if (g.phase === 'over' && g.inning >= 9 && g.score[0] === g.score[1] && g.inning < 15) fail('game ended tied early');
  return { g, st, steps };
}

for (const diff of DIFFS) {
  const tot = { user: 0, cpu: 0, userHits: 0, cpuHits: 0, wins: 0, res: {}, innings: 0, playT: 0, plays: 0, maxPlayT: 0, k: [0, 0], bb: [0, 0], hr: [0, 0] };
  for (let i = 1; i <= GAMES; i++) {
    const { g, st } = playGame(i, diff, i % 2 === 0);
    const u = g.user, c = 1 - u;
    tot.user += g.score[u]; tot.cpu += g.score[c];
    tot.userHits += g.hits[u]; tot.cpuHits += g.hits[c];
    tot.hr[0] += g.stats.hr[u]; tot.hr[1] += g.stats.hr[c];
    if (g.winner === u) tot.wins++;
    tot.innings += g.inning;
    for (const k in st.results) tot.res[k] = (tot.res[k] || 0) + st.results[k];
    tot.playT += st.playT; tot.plays += st.plays; tot.maxPlayT = Math.max(tot.maxPlayT, st.maxPlayT);
    if (failures > 5) break;
  }
  const n = GAMES;
  console.log(`\n== ${diff} · ${n} games ==`);
  console.log(`runs/game  user ${(tot.user / n).toFixed(2)}  cpu ${(tot.cpu / n).toFixed(2)}   hits/game user ${(tot.userHits / n).toFixed(1)} cpu ${(tot.cpuHits / n).toFixed(1)}   HR/game user ${(tot.hr[0] / n).toFixed(2)} cpu ${(tot.hr[1] / n).toFixed(2)}`);
  console.log(`bot win% ${(100 * tot.wins / n).toFixed(0)}  avg innings ${(tot.innings / n).toFixed(1)}  avg play ${(tot.playT / tot.plays).toFixed(1)}s  longest play ${tot.maxPlayT.toFixed(1)}s`);
  const all = Object.values(tot.res).reduce((a, b) => a + b, 0);
  console.log(Object.entries(tot.res).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(100 * v / all).toFixed(1)}%`).join('  '));
}

if (failures) {
  console.error(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log('\nAll simulation checks passed.');
