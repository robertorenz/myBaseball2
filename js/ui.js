// Heads-up display and modal dialogs. All DOM work lives here.
import { PITCHES, DIFFICULTY, ZONE, AIM } from './constants.js';
import { ordinal } from './sim/game.js';

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class UI {
  constructor(handlers) {
    this.h = handlers;
    this.hud = $('#hud');
    this.bug = $('#scorebug');
    this.banner = $('#banner');
    this.card = $('#batterCard');
    this.info = $('#pitchInfo');
    this.panel = $('#pitchPanel');
    this.hint = $('#hint');
    this.toast = $('#toast');
    this.actBtn = $('#actBtn');
    this.modalRoot = $('#modalRoot');
    this.sig = '';
    this.bannerT = 0;
    this.toastT = 0;
    this.pitchSel = 0;
    this.lastPitch = '';
    this.modal = null;

    PITCHES.forEach((p, i) => {
      const b = el('button', 'pitch-btn', `<span class="key">${i + 1}</span><span class="pname">${p.name}</span><span class="pmph">${p.mph} mph</span>`);
      b.type = 'button';
      b.addEventListener('click', () => this.h.selectPitch(i));
      this.panel.appendChild(b);
    });
    $('#btnPause').addEventListener('click', () => this.h.pause());
    $('#btnSound').addEventListener('click', () => this.h.toggleSound());
    this.actBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.h.action();
    });
    this.setSound(true);
  }

  get modalOpen() { return !!this.modal; }

  setSound(on) {
    const b = $('#btnSound');
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.title = on ? 'Sound on (M)' : 'Sound off (M)';
    b.classList.toggle('off', !on);
  }

  setPitch(i) {
    this.pitchSel = i;
    [...this.panel.children].forEach((b, k) => b.classList.toggle('sel', k === i));
  }

  // ---- modals ------------------------------------------------------------

  showModal({ title, kicker, body, actions, wide }) {
    this.closeModal();
    const back = el('div', 'modal-back');
    const box = el('div', 'modal' + (wide ? ' wide' : ''));
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    if (kicker) box.appendChild(el('div', 'modal-kicker', esc(kicker)));
    box.appendChild(el('h2', 'modal-title', esc(title)));
    const content = el('div', 'modal-body');
    if (typeof body === 'string') content.innerHTML = body;
    else if (body) content.appendChild(body);
    box.appendChild(content);
    const row = el('div', 'modal-actions');
    for (const a of actions) {
      const b = el('button', 'btn' + (a.primary ? ' primary' : ''), esc(a.label));
      b.type = 'button';
      b.addEventListener('click', () => a.onClick());
      row.appendChild(b);
      if (a.primary) setTimeout(() => b.focus(), 30);
    }
    box.appendChild(row);
    back.appendChild(box);
    this.modalRoot.appendChild(back);
    this.modal = back;
    requestAnimationFrame(() => back.classList.add('in'));
  }

  closeModal() {
    if (this.modal) this.modal.remove();
    this.modal = null;
  }

  controlsHtml() {
    return `
      <div class="help-grid">
        <div class="help-col">
          <h3>At the plate</h3>
          <ul>
            <li><b>Mouse</b> or <b>arrow keys</b> — move the bat circle</li>
            <li><b>Click</b> or <b>Space</b> — swing</li>
            <li>Swing early to pull the ball, late to go the other way</li>
            <li>Get under the ball for a fly ball, on top of it for a grounder</li>
          </ul>
        </div>
        <div class="help-col">
          <h3>On the mound</h3>
          <ul>
            <li><b>1 – 4</b> — choose a pitch</li>
            <li><b>Mouse</b> or <b>arrow keys</b> — aim</li>
            <li><b>Click</b> or <b>Space</b> — start the windup</li>
            <li><b>Click again</b> as the ring closes on the target for accuracy</li>
          </ul>
        </div>
      </div>
      <p class="help-foot">Fielding and baserunning are automatic. <b>P</b> or <b>Esc</b> pauses, <b>M</b> mutes.</p>`;
  }

  showStart(saved, onStart) {
    const o = { innings: 3, difficulty: 'pro', userHome: false, ...saved };
    const body = el('div');
    const group = (label, key, choices) => {
      const wrap = el('div', 'opt');
      wrap.appendChild(el('div', 'opt-label', label));
      const seg = el('div', 'seg');
      for (const [val, text] of choices) {
        const b = el('button', 'seg-btn' + (o[key] === val ? ' sel' : ''), text);
        b.type = 'button';
        b.addEventListener('click', () => {
          o[key] = val;
          [...seg.children].forEach((c) => c.classList.toggle('sel', c === b));
        });
        seg.appendChild(b);
      }
      wrap.appendChild(seg);
      body.appendChild(wrap);
    };
    body.appendChild(el('p', 'lead', 'You manage the <b>Harbor Herons</b> against the computer’s <b>Canyon Coyotes</b>. You swing the bat and throw the pitches; your fielders and runners handle the rest.'));
    group('Game length', 'innings', [[3, '3 innings'], [6, '6 innings'], [9, '9 innings']]);
    group('Difficulty', 'difficulty', Object.entries(DIFFICULTY).map(([k, v]) => [k, v.label]));
    group('Your club', 'userHome', [[false, 'Visitors · bat first'], [true, 'Home · pitch first']]);
    const help = el('details', 'help-details');
    help.innerHTML = `<summary>How to play</summary>${this.controlsHtml()}`;
    body.appendChild(help);
    this.showModal({
      kicker: 'myBaseball2', title: 'Play ball', body, wide: true,
      actions: [{ label: 'Start game', primary: true, onClick: () => onStart(o) }],
    });
  }

  showPause(onResume, onNew) {
    this.showModal({
      kicker: 'Paused', title: 'Time out', body: this.controlsHtml(), wide: true,
      actions: [
        { label: 'New game', onClick: onNew },
        { label: 'Resume', primary: true, onClick: onResume },
      ],
    });
  }

  lineScoreHtml(game) {
    const n = Math.max(game.innings, game.line[0].length);
    let h = '<table class="linescore"><thead><tr><th></th>';
    for (let i = 1; i <= n; i++) h += `<th>${i}</th>`;
    h += '<th class="tot">R</th><th class="tot">H</th></tr></thead><tbody>';
    for (let t = 0; t < 2; t++) {
      h += `<tr><td class="tname"><i style="background:${game.teams[t].css}"></i>${esc(game.teams[t].name)}</td>`;
      for (let i = 0; i < n; i++) h += `<td>${game.line[t][i] != null ? game.line[t][i] : (t === 1 && i < game.line[0].length ? 'x' : '')}</td>`;
      h += `<td class="tot">${game.score[t]}</td><td class="tot">${game.hits[t]}</td></tr>`;
    }
    return h + '</tbody></table>';
  }

  showGameOver(game, onAgain) {
    const u = game.user, c = 1 - u;
    const title = game.winner === -1 ? 'It ends in a tie' : game.winner === u ? 'Herons win!' : 'Coyotes win';
    const st = game.stats;
    const body = `${this.lineScoreHtml(game)}
      <div class="stat-row">
        <div><span>${st.k[u]}</span>Strikeouts thrown</div>
        <div><span>${st.hr[u]}</span>Home runs hit</div>
        <div><span>${st.pitches[u]}</span>Pitches thrown</div>
        <div><span>${st.k[c]}</span>Times struck out</div>
      </div>`;
    this.showModal({
      kicker: `Final · ${game.score[u]} – ${game.score[c]}`, title, body, wide: true,
      actions: [{ label: 'Play again', primary: true, onClick: onAgain }],
    });
  }

  // ---- HUD ---------------------------------------------------------------

  showBanner(e) {
    this.banner.className = `show ${e.tone}`;
    $('.b-text', this.banner).textContent = e.text;
    $('.b-sub', this.banner).textContent = e.sub || '';
    this.banner.classList.toggle('small', e.dur < 1.2);
    this.bannerT = e.dur;
  }

  showToast(text, tone = '') {
    this.toast.textContent = text;
    this.toast.className = `show ${tone}`;
    this.toastT = 1.1;
  }

  onEvent(e) {
    if (e.type === 'banner') this.showBanner(e);
    else if (e.type === 'release') this.lastPitch = `${e.name} · ${e.mph} mph`;
    else if (e.type === 'meter') {
      const [t, tone] = e.err < 0.12 ? ['Perfect release', 'good'] : e.err < 0.35 ? ['Good release', 'good'] : e.err < 0.65 ? ['Loose release', ''] : ['Wild!', 'bad'];
      this.showToast(t, tone);
    } else if (e.type === 'timing') {
      const ms = Math.round(Math.abs(e.dtc) * 1000);
      if (e.a < 0.22) this.showToast('Perfect timing', 'good');
      else this.showToast(`${e.a > 1 ? 'Way too ' : ''}${e.dtc < 0 ? (e.a > 1 ? 'early' : 'Early') : (e.a > 1 ? 'late' : 'Late')} · ${ms} ms`, e.a > 1 ? 'bad' : '');
    } else if (e.type === 'ready') this.sig = '';
  }

  tick(dt) {
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.banner.classList.remove('show');
    }
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.toast.classList.remove('show');
    }
  }

  refresh(game, touch) {
    if (!game) {
      this.hud.classList.add('hidden');
      return;
    }
    this.hud.classList.remove('hidden');
    const ph = game.phase;
    const atBat = ph === 'prePitch' || ph === 'windup' || ph === 'pitch' || ph === 'afterPitch';
    const bases = [1, 2, 3].map((b) => (game.play && ph === 'live'
      ? game.play.runners.some((r) => !r.out && !r.scored && !r.running && r.from === b)
      : game.onBase.some((r) => r.base === b)) ? 1 : 0).join('');
    const sig = [ph, game.inning, game.half, game.outs, game.balls, game.strikes, game.score.join('-'), bases,
      game.order.join('-'), game.abPitches.length, this.lastPitch, this.pitchSel, game.play && game.play.hr ? 1 : 0, touch ? 1 : 0].join('|');
    if (sig === this.sig) return;
    this.sig = sig;

    // Score bug.
    const row = (t) => `<div class="sb-row${game.half === t ? ' batting' : ''}"><i style="background:${game.teams[t].css}"></i>
      <span class="sb-abbr">${game.teams[t].abbr}</span><span class="sb-runs">${game.score[t]}</span></div>`;
    const base = (i, x, y) => `<rect class="${bases[i] === '1' ? 'on' : ''}" x="${x}" y="${y}" width="13" height="13" transform="rotate(45 ${x + 6.5} ${y + 6.5})"/>`;
    const outs = Math.min(game.outs, 3);
    this.bug.innerHTML = `
      <div class="sb-teams">${row(0)}${row(1)}</div>
      <div class="sb-state">
        <div class="sb-inning"><span class="arrow">${game.half === 0 ? '▲' : '▼'}</span>${ordinal(game.inning)}</div>
        <svg class="sb-bases" viewBox="0 0 52 40" aria-label="Bases">${base(1, 19.5, 3)}${base(2, 4, 18.5)}${base(0, 35, 18.5)}</svg>
        <div class="sb-count"><b>${game.balls}</b>-<b>${game.strikes}</b></div>
        <div class="sb-outs" aria-label="${outs} outs">${[0, 1, 2].map((i) => `<i class="${i < outs ? 'on' : ''}"></i>`).join('')}<span>OUT</span></div>
      </div>`;

    // Batter card.
    const b = game.batter;
    this.card.innerHTML = `<div class="k">${game.userBatting ? 'You are batting' : 'You are pitching'}</div>
      <div class="n"><span class="num" style="background:${game.battingTeam.css}">${b[0]}</span>${esc(b[1])}</div>
      <div class="t">${esc(game.battingTeam.name)} · ${game.order[game.half] + 1} of 9</div>`;

    // Pitch chart.
    const W = 96, H = 118, sx = (x) => ((x - AIM.x0) / (AIM.x1 - AIM.x0)) * W, sy = (y) => H - ((y - AIM.y0) / (AIM.y1 - AIM.y0)) * H;
    const flip = game.userBatting ? 1 : -1; // the pitcher sees the zone mirrored
    const dots = game.abPitches.map((p, i) => `<circle class="${p.kind}" cx="${sx(p.x * flip).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="5.2"/>
      <text x="${sx(p.x * flip).toFixed(1)}" y="${(sy(p.y) + 2.6).toFixed(1)}">${i + 1}</text>`).join('');
    this.info.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="chart" aria-label="Pitch chart">
        <rect x="${sx(ZONE.x0)}" y="${sy(ZONE.y1)}" width="${sx(ZONE.x1) - sx(ZONE.x0)}" height="${sy(ZONE.y0) - sy(ZONE.y1)}"/>${dots}</svg>
      <div class="pi-text"><div class="k">Last pitch</div><div class="v">${esc(this.lastPitch || '—')}</div>
      <div class="legend"><span class="ball">Ball</span><span class="strike">Strike</span><span class="inplay">In play</span></div></div>`;

    // Contextual controls.
    const pitching = !game.userBatting && (ph === 'prePitch' || ph === 'windup');
    this.panel.classList.toggle('show', pitching);
    this.panel.classList.toggle('locked', ph === 'windup');
    let hint = '';
    if (game.userBatting && atBat) hint = touch ? 'Drag to move the bat · tap SWING' : 'Move the mouse to place the bat · <b>Click</b> or <b>Space</b> to swing';
    else if (ph === 'prePitch') hint = touch ? 'Pick a pitch · drag to aim · tap THROW' : 'Pick a pitch <b>1–4</b> · aim with the mouse · <b>Click</b> or <b>Space</b> to throw';
    else if (ph === 'windup') hint = touch ? 'Tap THROW again as the ring closes' : '<b>Click again</b> as the ring closes on the target';
    else if (ph === 'live' && game.play && game.play.hr) hint = touch ? 'Tap to skip the trot' : '<b>Space</b> to skip the trot';
    this.hint.innerHTML = hint;
    this.hint.classList.toggle('show', !!hint);
    const act = touch && (atBat || (ph === 'live' && game.play && game.play.hr));
    this.actBtn.classList.toggle('show', !!act);
    this.actBtn.textContent = game.userBatting ? 'SWING' : ph === 'live' ? 'SKIP' : 'THROW';
  }
}
