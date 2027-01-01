// the Pals page: you in the middle and your people around you, nearer the more
// lately their ship was heard. The list beside it has the same people as text.
// Loaded before app.js and uses its helpers, so nothing here runs until asked to.
'use strict';

const CIRCLE = {
  who: new Map(),   // ship -> what /api/pals or /api/watch says of it
  q: '', tag: null, // what's being looked for
  sel: null, hot: null, extra: null, // the open ship, the one pointed at, and an open stranger
  spots: new Map(), // ship -> its place on the stage
  rings: [], W: 0, H: 0, k: 1, slow: 1, raf: 0, nap: 0, brisk: 0, t: 0, poll: 0, read: 0, sum: null, built: false, seq: 0,
};
const DAY = 864e5;
// the orbits, inside out
const BANDS = [['online', 48], ['today', 36], ['this week', 30], ['longer ago', 24]];
const bandOf = (p) => (p.status === 'live' ? 0 : !p.last ? 3 : Date.now() - p.last < DAY ? 1 : Date.now() - p.last < 7 * DAY ? 2 : 3);
const isFriend = (p) => !!(p.target && p.leech);
const relOf = (p) => (isFriend(p) ? 'mutual' : p.leech ? 'asks' : p.target ? 'sent' : 'watch');
const profOf = (ship) => PROFS.get(ship)?.p || {};
const nameOf = (ship) => profOf(ship).name || ship;
const placeOf = (ship) => { let n = 7; for (const c of ship) n = (n * 31 + c.charCodeAt(0)) >>> 0; return n; }; // people keep their order round a ring

// a face: their picture, or the sigil of the ship (or of the planet a moon belongs to)
function faceOf(ship) {
  const pic = profOf(ship).pic;
  if (okUrl(pic)) return `<img src="${esc(pic)}" alt="" loading="lazy" draggable="false" referrerpolicy="no-referrer" data-of="${esc(ship)}">`;
  return sigilFace(ship);
}
const sigilFace = (ship) => sigilSvg(sigilOK(ship) || ship.length > 28 ? ship : '~' + ship.slice(-13), 48, 'currentColor', 'var(--face)') || '<i class="nobody"></i>';
const heard = (p) => (p.status === 'live' ? 'online' : p.last ? shortAgo(p.last) : p.status === 'dead' ? 'offline' : 'not heard');
const sentText = (p) => (p.palAck === true ? 'Delivered, not added back yet' : p.palAck === false ? 'Their ship turned it down' : 'Not delivered yet');

// a whole ship name we don't have: with a ~ it's meant as one, without it only if nobody matches
const strangerIn = (q) => { const s = normalize(q); return s && /^~(?:[a-z]{3}|[a-z]{6}(?:--?[a-z]{6})*)$/.test(s) && s !== me?.ship && !CIRCLE.who.has(s) && (q[0] === '~' || ![...CIRCLE.who.values()].some(shows)) ? s : null; };
const STAR = '★'; // picked like a tag: everyone you watch, pals or not
function shows(p) {
  if (CIRCLE.tag === STAR ? !p.watched : CIRCLE.tag && !(p.tags || []).includes(CIRCLE.tag)) return false;
  const q = CIRCLE.q; if (!q) return true;
  const f = profOf(p.ship); return p.ship.includes(q) || [f.name, f.status, ...(p.tags || [])].some((x) => x && x.toLowerCase().includes(q));
}

// ---------------------------------------------------------------- opening it

async function pals() {
  setTab('pals'); mapMode(false); $('view').hidden = true; $('circle').hidden = false;
  buildCircle(); circleSize(); drawCircle();
  CIRCLE.t = 0; circleRun();
  await readCircle();
  circlePoll();
  get('/peers/sum').then((s) => { CIRCLE.sum = s; drawPeerLine(); }).catch(() => {});
}
const circleOpen = () => !$('circle').hidden;

async function readCircle() {
  const seq = ++CIRCLE.seq;
  const [ps, w] = await Promise.all([me?.pals ? get('/pals') : [], get('/watch').catch(() => [])]);
  if (seq !== CIRCLE.seq) return; // something newer is on its way
  WATCHED = new Set(w.map((x) => x.ship));
  CIRCLE.who = new Map([...w, ...ps].filter((p) => p.ship !== me?.ship).map((p) => [p.ship, { ...p, watched: WATCHED.has(p.ship) }]));
  CIRCLE.read = Date.now();
  drawCircle(); readFaces();
}

// everyone's profile in one go; people online we have none for are followed
let facesAt = 0;
async function readFaces() {
  if (!me?.groups || Date.now() - facesAt < 3e5 && ![...CIRCLE.who.keys(), me.ship].some((s) => !PROFS.has(s))) return;
  facesAt = Date.now();
  const look = async () => {
    const r = await fetch('/~/scry/contacts/v1/directory.json', { credentials: 'include' }); if (!r.ok) throw new Error('http ' + r.status);
    const d = await r.json() || {};
    for (const s of [...CIRCLE.who.keys(), me.ship]) { const x = d[s]; PROFS.set(s, { at: Date.now(), p: x ? toProfile({ ...x.contact, ...x.mod }) : null }); }
    drawCircle();
  };
  try {
    await look();
    const ask = [...CIRCLE.who.values()].filter((p) => p.status === 'live' && !PROFS.get(p.ship)?.p && !MET.has(p.ship)).map((p) => p.ship).slice(0, 60);
    if (!ask.length) return;
    ask.forEach((s) => MET.add(s));
    if (!(await meet(ask)).ok) return;
    for (const wait of [3000, 9000]) { await new Promise((ok) => setTimeout(ok, wait)); if (!circleOpen()) { facesAt = 0; return; } await look(); }
  } catch {}
}

// small movements when something changes, and only then
const stir = (el, frames, ms = 260, more = {}) => (reduceMotion || !el?.animate ? null : el.animate(frames, { duration: ms, easing: 'cubic-bezier(.2, .7, .3, 1)', ...more }));
const fadeIn = (el, ms = 240) => stir(el, [{ opacity: 0, translate: '0 5px' }, { opacity: 1, translate: '0 0' }], ms);
const ripple = (ship, colour, times = 1) => stir(CIRCLE.spots.get(ship)?.el.querySelector('.cf'), [{ outline: `1.5px solid ${colour}`, outlineOffset: '0px' }, { outline: '1.5px solid transparent', outlineOffset: '20px' }], 1300, { iterations: times, easing: 'ease-out' });
// a ripple when somebody answers
function heardFrom(ship) {
  ripple(ship, 'var(--ok)');
}
// who's here, kept current while the page is open. The agent asks the ones it hasn't heard lately
function circlePoll() {
  clearTimeout(CIRCLE.poll);
  const go = async () => {
    if (!circleOpen()) return;
    let wait = 10000;
    if (!document.hidden && auto.on && CIRCLE.who.size) try {
      const r = await fetch(API + '/status', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify([...CIRCLE.who.keys()]) });
      if (r.ok) {
        const res = await r.json(); let moved = false;
        for (const [s, p] of CIRCLE.who) {
          const v = res[s]; if (!v) continue;
          if (v[2]) wait = 3000;
          if (v[0] === 'live' && (v[1] || 0) > (p.last || 0) + 1000) heardFrom(s);
          if (p.status !== v[0] || p.last !== v[1]) { p.status = v[0]; p.last = v[1]; moved = true; }
        }
        if (moved) drawCircle();
      }
    } catch {}
    if (!document.hidden && Date.now() - CIRCLE.read > 60000) await readCircle().catch(() => {}); // somebody may have added us
    clearTimeout(CIRCLE.poll); CIRCLE.poll = setTimeout(go, wait);
  };
  go();
}

// ---------------------------------------------------------------- the frame of it

function buildCircle() {
  if (CIRCLE.built) return; CIRCLE.built = true;
  const root = $('circle');
  root.innerHTML = `<section class="stage cstage" id="cstage" aria-label="Your pals, nearer the more lately they were heard from">
      <canvas class="cplate" id="cplate" aria-hidden="true"></canvas><svg class="crings" id="crings" aria-hidden="true"></svg><div class="cpeople" id="cpeople"></div>
      <div class="hud title"><div class="crumbs"><b>Pals</b></div><div id="csub"></div></div>
      <div class="hud ctags" id="ctags"></div><a class="hud cpeers" id="cpeers" href="#/peers" hidden></a>
      <button class="hud ib" id="csidebtn" data-do="side" aria-label="Side panel"></button>
      <div class="hud cnote" id="cnote" aria-live="polite"></div>
    </section>
    <div class="side"><form class="cfind" id="cfind" autocomplete="off"><input id="cq" placeholder="Find or add a pal" spellcheck="false" autocapitalize="off" aria-label="Find or add a pal"></form>
      <div class="croster" id="croster"></div><aside class="panel ccard" id="ccard" hidden></aside></div>`;
  $('csidebtn').innerHTML = ICO.side; circleSideState();
  const over = (e) => { const b = e.target.closest?.('[data-who]'); point(b ? b.dataset.who : null); };
  root.addEventListener('pointerover', over); root.addEventListener('pointerleave', () => point(null));
  root.addEventListener('click', (e) => {
    const act = e.target.closest('[data-do]'), who = e.target.closest('[data-who]');
    if (act) { e.preventDefault(); return circleDo(act.dataset.do, act.dataset.ship || who?.dataset.who || CIRCLE.sel, act); }
    if (who) return openPerson(who.dataset.who);
    if (e.target.closest('#cstage') && !e.target.closest('.hud')) openPerson(null);
  });
  root.addEventListener('error', (e) => { const i = e.target; if (i.dataset?.of) { const s = i.dataset.of, f = PROFS.get(s); if (f?.p) f.p = { ...f.p, pic: '' }; i.outerHTML = sigilFace(s); } }, true);
  $('cq').oninput = () => { CIRCLE.q = $('cq').value.trim().toLowerCase(); if (CIRCLE.sel) openPerson(null); drawCircle(); };
  $('cfind').onsubmit = (e) => {
    e.preventDefault(); const exact = normalize(CIRCLE.q), s = CIRCLE.who.has(exact) ? exact : strangerIn(CIRCLE.q) || (CIRCLE.q && [...CIRCLE.who.values()].find(shows)?.ship);
    if (s) openPerson(s);
  };
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !circleOpen()) return;
    if (CIRCLE.sel) openPerson(null); else if (CIRCLE.q || CIRCLE.tag) { $('cq').value = CIRCLE.q = ''; CIRCLE.tag = null; drawCircle(); }
  });
  new ResizeObserver(() => { if (circleOpen()) { circleSize(); placePeople(); } }).observe($('cstage'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && circleOpen()) { CIRCLE.t = 0; circleRun(); } });
}
// the list can be put away. Opening somebody brings the panel out for as long as they're open
let circleSide = true;
try { circleSide = localStorage.getItem('sextant-pals-side') !== '0'; } catch {}
function circleSideState() {
  const out = circleSide || !!CIRCLE.sel, b = $('csidebtn'); $('circle').classList.toggle('wide', !out);
  b.classList.toggle('on', out); b.title = out ? 'Hide the side panel' : 'Show the side panel'; b.setAttribute('aria-pressed', out);
}
function circleSideFlip() {
  const out = circleSide || !!CIRCLE.sel; circleSide = !out; try { localStorage.setItem('sextant-pals-side', circleSide ? '1' : '0'); } catch {}
  if (out && CIRCLE.sel) openPerson(null); else circleSideState();
}
const backText = () => (circleSide ? '‹ Everyone' : '‹ Close');
function circleSize() {
  const b = $('cstage').getBoundingClientRect(); CIRCLE.W = b.width; CIRCLE.H = b.height;
  CIRCLE.k = Math.max(.66, Math.min(1.2, Math.min(b.width / 760, b.height / 600)));
}
function point(ship) {
  if (ship === CIRCLE.hot) return; CIRCLE.hot = ship;
  for (const [s, o] of CIRCLE.spots) o.el.classList.toggle('hot', s === ship);
  for (const e of $('croster').querySelectorAll('.cp')) e.classList.toggle('hot', e.dataset.who === ship);
  if (reduceMotion) circleLines();
}
function drawCircle() {
  if (!CIRCLE.built) return;
  const all = [...CIRCLE.who.values()], n = (f) => all.filter(f).length, on = n((p) => p.status === 'live' && (p.target || p.leech));
  const sub = !CIRCLE.read ? 'Reading your pals' : [`<b class="on">${on} online</b>`, plural(n(isFriend), 'mutual'), n((p) => relOf(p) === 'asks') && `<b class="asks">${n((p) => relOf(p) === 'asks')} waiting for you</b>`].filter(Boolean).join(' · ');
  if (CIRCLE.sub !== sub) { const was = CIRCLE.sub; CIRCLE.sub = sub; $('csub').innerHTML = sub; if (was) stir($('csub'), [{ opacity: .25 }, { opacity: 1 }], 500); }
  const tags = new Map(); for (const p of all) for (const t of p.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
  const seen = n((p) => p.watched); if (CIRCLE.tag && !(CIRCLE.tag === STAR ? seen : tags.has(CIRCLE.tag))) CIRCLE.tag = null;
  const chips = (seen ? `<button class="ctag${CIRCLE.tag === STAR ? ' on' : ''}" data-do="tag" data-tag="${STAR}" aria-pressed="${CIRCLE.tag === STAR}">★ Watching<small>${seen}</small></button>` : '') + [...tags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, c]) => `<button class="ctag${CIRCLE.tag === t ? ' on' : ''}" data-do="tag" data-tag="${esc(t)}" aria-pressed="${CIRCLE.tag === t}">${esc(t)}<small>${c}</small></button>`).join('');
  if (CIRCLE.chips !== chips) {
    const had = new Set([...$('ctags').children].map((e) => e.dataset.tag)), first = CIRCLE.chips == null; CIRCLE.chips = chips; $('ctags').innerHTML = chips;
    if (!first) for (const e of $('ctags').children) if (!had.has(e.dataset.tag)) fadeIn(e);
  }
  placePeople(); drawRoster(); if (CIRCLE.sel) drawPerson();
}
function drawPeerLine() {
  const s = CIRCLE.sum, el = $('cpeers'); if (!el || !s) return; el.hidden = false;
  el.title = 'Every ship yours knows';
  el.innerHTML = `<span><b class="on">${s.live.toLocaleString()}</b> of ${s.n.toLocaleString()} peers<span class="wide"> online</span></span><i class="cbar"><i style="width:${s.n ? (100 * s.live) / s.n : 0}%"></i></i><span class="go">›</span>`;
}

// ---------------------------------------------------------------- the stage

// an ellipse walked at an even pace: t (0 to 1) to a point on it
function walk(rx, ry) {
  const N = 120, at = [0]; let px = rx, py = 0;
  for (let i = 1; i <= N; i++) { const a = (i / N) * 2 * Math.PI, x = rx * Math.cos(a), y = ry * Math.sin(a); at.push(at[i - 1] + Math.hypot(x - px, y - py)); px = x; py = y; }
  const len = at[N];
  return { len, at: (t) => {
    const d = (t - Math.floor(t)) * len; let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; at[m] <= d ? (lo = m) : (hi = m); }
    const a = ((lo + (d - at[lo]) / (at[hi] - at[lo] || 1)) / N) * 2 * Math.PI; return [rx * Math.cos(a), ry * Math.sin(a)];
  } };
}
// as many rings as it takes: each band of time gets one, or more if it's crowded
function planRings(people) {
  const { W, H, k } = CIRCLE, by = BANDS.map(() => []);
  for (const p of people) by[bandOf(p)].push(p);
  by.forEach((l) => l.sort((a, b) => placeOf(a.ship) - placeOf(b.ship)));
  const bands = by.map((l, b) => ({ b, l, n: 1 })).filter((x) => x.l.length);
  if (!bands.length) return [];
  const X = Math.max(60, W / 2 - 52 * k), Y = Math.max(60, H / 2 - Math.max(50 * k, W < 500 ? 60 : 0));
  let out = [], fit = 1;
  for (let go = 0; go < 30; go++) {
    const R = bands.reduce((t, x) => t + x.n, 0), lo = R === 1 ? .62 : R === 2 ? .46 : .36; let i = 0, tight = null; out = [];
    for (const x of bands) {
      const size = Math.max(13, BANDS[x.b][1] * k * fit), room = size + (x.b === 0 ? 30 : 12) * k * fit, rings = [];
      for (let j = 0; j < x.n; j++, i++) { const f = R === 1 ? lo : lo + (1 - lo) * (i / (R - 1)); rings.push({ b: x.b, size, rx: X * f, ry: Y * f, path: walk(X * f, Y * f), label: j === x.n - 1 }); }
      const total = rings.reduce((t, r) => t + r.path.len, 0);
      if (total < x.l.length * room && (!tight || total / (x.l.length * room) < tight.v)) tight = { x, v: total / (x.l.length * room) };
      let from = 0; rings.forEach((r, j) => { const to = j === rings.length - 1 ? x.l.length : from + Math.round((x.l.length * r.path.len) / total); r.who = x.l.slice(from, to); from = to; });
      out.push(...rings);
    }
    if (!tight) break;
    if (R < 7 && ((1 - lo) * Math.min(X, Y)) / R > 44 * k * fit) tight.x.n++; else fit *= .9; // another ring if there's room for one, or else smaller faces
  }
  return out;
}
function placePeople() {
  const host = $('cpeople'), { W, H, k, spots } = CIRCLE; if (!W || !H) return;
  const people = [...CIRCLE.who.values()]; if (CIRCLE.extra && !CIRCLE.who.has(CIRCLE.extra.ship)) people.push(CIRCLE.extra);
  const old = CIRCLE.rings; CIRCLE.rings = planRings(people); CIRCLE.rings.forEach((r, i) => { r.turn = old[i]?.turn ?? i * .137; });
  $('crings').setAttribute('viewBox', `${-W / 2} ${-H / 2} ${W} ${H}`);
  if (!$('clines')) $('crings').innerHTML = '<g id="corbits"></g><g id="ctails"><path/><path/><path/></g><g id="clines"></g>';
  drawRings(); drawPlate();
  let mine = $('cme');
  if (!mine) { mine = document.createElement('button'); mine.id = 'cme'; mine.className = 'cme'; mine.tabIndex = -1; mine.title = 'You'; mine.onclick = (e) => { e.stopPropagation(); openPerson(null); }; host.append(mine); }
  const face = faceOf(me?.ship || '~zod'); if (mine.dataset.f !== face) { mine.dataset.f = face; mine.innerHTML = face; }
  mine.style.setProperty('--s', 62 * k + 'px');
  const left = new Set(spots.keys());
  CIRCLE.rings.forEach((r) => r.who.forEach((p, i) => {
    let o = spots.get(p.ship); left.delete(p.ship);
    if (!o) { const el = document.createElement('button'); el.tabIndex = -1; el.dataset.who = p.ship; el.innerHTML = '<span class="cf"></span><i class="cbadge"></i><span class="cn"></span>'; host.append(el); o = { el, x: 0, y: 0 }; spots.set(p.ship, o); stir(el, [{ opacity: 0, scale: .4 }, { scale: 1 }], 600); } // out from the middle
    o.ring = r; o.t = i / r.who.length; o.p = p;
    const rel = relOf(p), cls = `cb ${rel} ${p.status || 'none'}${r.b === 0 ? ' near' : ''}${shows(p) ? '' : ' dim'}${CIRCLE.sel === p.ship ? ' sel' : ''}${CIRCLE.hot === p.ship ? ' hot' : ''}`;
    if (o.el.className !== cls) o.el.className = cls;
    o.el.style.setProperty('--s', r.size.toFixed(1) + 'px');
    const [f, badge, n] = o.el.children, face = faceOf(p.ship), mark = rel === 'asks' ? 'cplus' : p.watched ? 'cstar' : '', name = nameOf(p.ship);
    if (o.face !== face) { const was = o.face; o.face = face; f.innerHTML = face; if (was) stir(f.firstChild, [{ opacity: 0 }, {}], 400); }
    if (o.mark !== mark) { const was = o.mark; o.mark = mark; badge.className = 'cbadge ' + mark; badge.textContent = { cplus: '+', cstar: '★' }[mark] || ''; if (was != null && mark) stir(badge, [{ scale: 0 }, { scale: 1.3, offset: .6 }, { scale: 1 }], 380); }
    if (o.name !== name) n.textContent = o.name = name;
    o.el.setAttribute('aria-label', `${name}, ${heard(p)}`);
    if (o.rel && o.rel !== rel && rel === 'mutual') ripple(p.ship, 'var(--acc)', 2); // it's mutual now
    else if (o.st && o.st !== p.status && p.status === 'live') ripple(p.ship, 'var(--ok)', 2);
    o.rel = rel; o.st = p.status || 'none';
  }));
  for (const s of left) { const { el } = spots.get(s); spots.delete(s); el.style.pointerEvents = 'none'; const a = stir(el, [{}, { opacity: 0, scale: .5 }], 320, { fill: 'forwards' }); a ? (a.onfinish = () => el.remove()) : el.remove(); }
  CIRCLE.brisk = performance.now() + 1600; if (CIRCLE.nap) circleRun();
  if (reduceMotion) stepPeople(1, 0);
}
// what the orbits are engraved on: a graduated limb, a scale along each orbit and a compass star
// under you. It stays still, so it's drawn once and again only when the layout or colours change
function drawPlate() {
  const c = $('cplate'), { W, H, k, rings } = CIRCLE, css = getComputedStyle($('circle')), v = (n) => css.getPropertyValue(n).trim(), acc = v('--acc-rgb'), ok = v('--ok'), dpr = Math.min(3, devicePixelRatio || 1);
  const key = [W, H, dpr, acc, ok, ...rings.map((r) => r.b + ':' + r.rx.toFixed() + ':' + r.ry.toFixed())].join(); if (CIRCLE.plate === key) return;
  const first = !CIRCLE.plate; CIRCLE.plate = key; c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  const g = c.getContext('2d'), ink = (a) => `rgba(${acc}, ${a})`, light = document.documentElement.classList.contains('light') ? 1.5 : 1;
  g.setTransform(dpr, 0, 0, dpr, (W * dpr) / 2, (H * dpr) / 2);
  const oval = (x, y) => { g.beginPath(); g.ellipse(0, 0, x, y, 0, 0, TAU); }, line = (a, w = 1) => { g.strokeStyle = ink(a * light); g.lineWidth = w; g.stroke(); };
  const ring = (x, y) => ({ x, y, path: walk(x, y) });
  // marks square to the curve, evenly spaced along it: every fifth longer, every tenth longer still
  const scale = (o, lens, alphas, gap, out = 1) => {
    const n = [360, 240, 180, 120, 60].find((q) => o.path.len / q >= gap) || 60, by = [[], [], []];
    for (let i = 0; i < n; i++) by[i % 10 === 0 ? 2 : i % 5 === 0 ? 1 : 0].push(i / n);
    by.forEach((l, z) => { g.beginPath(); for (const t of l) { const [x, y] = o.path.at(t), nx = x / (o.x * o.x), ny = y / (o.y * o.y), d = Math.hypot(nx, ny) || 1; g.moveTo(x, y); g.lineTo(x + (nx / d) * lens[z] * out, y + (ny / d) * lens[z] * out); } line(alphas[z]); });
  };
  const X = Math.max(60, W / 2 - 52 * k), Y = Math.max(60, H / 2 - Math.max(50 * k, W < 500 ? 60 : 0)), edge = W < 500 ? 10 : 27 * k, limb = ring(X + edge, Y + edge);
  // light falls from the middle; each band is a step darker than the one inside it
  for (const q of [...rings].reverse()) { oval(q.rx, q.ry); g.fillStyle = ink(.018 * light); g.fill(); }
  const inner = rings[0]; if (inner && inner.b === 0) { g.save(); g.scale(1, inner.ry / inner.rx); const f = g.createRadialGradient(0, 0, inner.rx * .45, 0, 0, inner.rx); f.addColorStop(0, 'transparent'); f.addColorStop(1, ok); g.globalAlpha = .07; g.fillStyle = f; g.beginPath(); g.arc(0, 0, inner.rx, 0, TAU); g.fill(); g.restore(); }
  // hour lines out to the limb
  g.beginPath(); for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, x = Math.cos(a), y = Math.sin(a), from = i % 2 ? .8 : .24; g.moveTo(x * limb.x * from, y * limb.y * from); g.lineTo(x * limb.x, y * limb.y); } line(.05);
  // the limb
  oval(limb.x, limb.y); line(.34); oval(limb.x - 3, limb.y - 3); line(.12); scale(limb, [4, 6, 9].map((n) => n * Math.max(.8, k)), [.2, .34, .6], 5);
  for (let i = 0; i < 4; i++) { const x = [0, limb.x, 0, -limb.x][i], y = [-limb.y, 0, limb.y, 0][i]; g.save(); g.translate(x, y); g.rotate((i * TAU) / 4); g.beginPath(); g.moveTo(0, 7); g.lineTo(-4, -1); g.lineTo(4, -1); g.closePath(); g.fillStyle = ink(.7); g.fill(); g.restore(); }
  for (const q of rings) scale({ x: q.rx, y: q.ry, path: q.path }, [2.5, 4, 6], q.b === 0 ? [.18, .3, .46] : [.1, .17, .28], 7, -1);
  // the star: long points to the quarters, short ones between, each half lit and half in shade
  const size = Math.min(92 * k, inner ? Math.min(inner.rx, inner.ry) - inner.size / 2 - 8 : 92 * k);
  oval(size * .8, size * .8); line(.13); oval(size * .8 - 3, size * .8 - 3); line(.07);
  for (const [n, far, w] of [[1, .74, .2], [0, 1, .24]]) for (let i = 0; i < 4; i++) {
    g.save(); g.rotate(((i + n / 2) * TAU) / 4);
    for (const side of [-1, 1]) { g.beginPath(); g.moveTo(0, 0); g.lineTo(side * size * w, -size * w); g.lineTo(0, -size * far); g.closePath(); g.fillStyle = ink((side < 0 ? .3 : .09) * (n ? .6 : 1) * light); g.fill(); line(.3); }
    g.restore();
  }
  if (!first) stir(c, [{ opacity: 0 }, { opacity: 1 }], 600);
}
// a short wake behind everyone online, along the way they're drifting
function drawTails() {
  const g = $('ctails'); if (!g) return;
  const d = ['', '', ''];
  for (const o of CIRCLE.spots.values()) {
    const r = o.ring; if (r.b !== 0 || !shows(o.p) || o.p.status !== 'live') continue;
    const [hx, hy] = r.path.at(o.t + r.turn); if (Math.hypot(hx - o.x, hy - o.y) > 4) continue; // on the way to somewhere else
    const skip = (r.size / 2 + 5) / r.path.len, long = Math.min(54 * CIRCLE.k, r.path.len / r.who.length - r.size - 12) / r.path.len / 3; if (long * r.path.len < 3) continue;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const [x, y] = r.path.at(o.t + r.turn - skip - long * (i + j / 2)); d[i] += `${j ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; }
  }
  d.forEach((x, i) => g.children[i].setAttribute('d', x));
}
function drawRings() {
  const g = $('corbits'), NS = 'http://www.w3.org/2000/svg', left = new Set(g.children), nth = {};
  for (const r of CIRCLE.rings) {
    const id = r.b + '-' + (nth[r.b] = (nth[r.b] ?? -1) + 1); let e = g.querySelector(`[data-r="${id}"]`);
    if (!e) { e = document.createElementNS(NS, 'g'); e.dataset.r = id; e.setAttribute('class', 'b' + r.b); e.append(document.createElementNS(NS, 'ellipse'), document.createElementNS(NS, 'text')); g.append(e); stir(e, [{ opacity: 0 }, { opacity: 1 }], 600); }
    left.delete(e); const [o, t] = e.children;
    o.style.rx = r.rx.toFixed(1) + 'px'; o.style.ry = r.ry.toFixed(1) + 'px';
    t.textContent = r.label ? BANDS[r.b][0] : ''; t.style.transform = `translateY(${(r.ry + 3).toFixed(1)}px)`;
  }
  for (const e of left) e.remove();
}
function stepPeople(ease, dt) {
  const { W, H } = CIRCLE;
  for (const r of CIRCLE.rings) r.turn += (dt * CIRCLE.slow) / (420 + 150 * r.b); // a lap takes seven minutes, more further out
  for (const o of CIRCLE.spots.values()) {
    const [x, y] = o.ring.path.at(o.t + o.ring.turn); o.x += (x - o.x) * ease; o.y += (y - o.y) * ease;
    o.el.style.transform = `translate3d(${(W / 2 + o.x).toFixed(2)}px, ${(H / 2 + o.y).toFixed(2)}px, 0)`;
  }
  circleLines();
}
// who's asking is tied to you by a thread, and so is whoever you point at or open
function circleLines() {
  const g = $('clines'); if (!g) return; let n = 0, i = 0;
  for (const [s, o] of CIRCLE.spots) {
    const on = s === CIRCLE.hot || s === CIRCLE.sel, ask = n < 12 && relOf(o.p) === 'asks' && shows(o.p); if (!on && !ask) continue; if (ask) n++;
    const d = Math.hypot(o.x, o.y) || 1, a = (36 * CIRCLE.k) / d, b = 1 - (o.ring.size / 2 + 3) / d; if (b <= a) continue;
    let l = g.children[i++]; if (!l) { l = document.createElementNS('http://www.w3.org/2000/svg', 'line'); g.append(l); }
    const c = (on ? 'on' : '') + (ask ? ' ask' : ''); if (l.getAttribute('class') !== c) l.setAttribute('class', c);
    l.setAttribute('x1', (o.x * b).toFixed(1)); l.setAttribute('y1', (o.y * b).toFixed(1)); l.setAttribute('x2', (o.x * a).toFixed(1)); l.setAttribute('y2', (o.y * a).toFixed(1));
  }
  while (g.children.length > i) g.lastChild.remove();
}
// every frame while people find their places; then a drift of a few pixels a second, which needs few
function circleRun() { clearTimeout(CIRCLE.nap); cancelAnimationFrame(CIRCLE.raf); CIRCLE.raf = requestAnimationFrame(circleFrame); }
function circleFrame(t) {
  if (!circleOpen() || document.hidden || reduceMotion) return;
  if (t < CIRCLE.brisk) CIRCLE.raf = requestAnimationFrame(circleFrame); else CIRCLE.nap = setTimeout(circleRun, 80 + CIRCLE.spots.size * .7);
  const dt = CIRCLE.t ? Math.min(.1, (t - CIRCLE.t) / 1000) : .016; CIRCLE.t = t;
  CIRCLE.slow += ((CIRCLE.hot ? 0 : 1) - CIRCLE.slow) * Math.min(1, dt * 6); // they hold still to be clicked
  stepPeople(1 - Math.exp(-dt * 4.5), dt); drawTails();
}

// ---------------------------------------------------------------- the list

function drawRoster() {
  const el = $('croster'), all = [...CIRCLE.who.values()].filter(shows), nm = (a, b) => nameOf(a.ship).replace(/^~/, '').localeCompare(nameOf(b.ship).replace(/^~/, '')), late = (a, b) => (b.last || 0) - (a.last || 0) || nm(a, b);
  const row = (p) => {
    const f = profOf(p.ship), rel = relOf(p), sub = rel === 'sent' ? sentText(p) : f.status || (f.name ? p.ship : '');
    return `<div class="cp ${p.status || 'none'} ${rel}${CIRCLE.hot === p.ship ? ' hot' : ''}" data-who="${esc(p.ship)}"><button class="cpm"><span class="cf">${faceOf(p.ship)}</span><span class="cpt"><b>${esc(nameOf(p.ship))}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>
      ${rel === 'asks' && !star ? '<button class="primary cadd" data-do="add">Add back</button>' : `<span class="cwhen">${p.status === 'live' ? '' : esc(heard(p))}</span>${me?.groups && rel !== 'watch' && !star ? `<button class="ib cmsg" data-do="message" title="Message" aria-label="Message ${esc(nameOf(p.ship))}"><svg viewBox="0 0 24 24"><path d="M4 5.5h16v11H10l-4.5 3.5v-3.5H4z"/></svg></button>` : ''}${rel === 'watch' || star ? `<button class="ib" data-do="unwatch" title="Stop watching" aria-label="Stop watching ${esc(p.ship)}">✕</button>` : ''}`}</div>`;
  };
  const test = me?.hark ? '<button data-do="test" title="Send yourself a sample alert">Test alert</button>' : '', star = CIRCLE.tag === STAR;
  const part = (title, list, more = '') => (list.length ? `<section><h3>${title}<small>${list.length}</small>${more}</h3>${list.map(row).join('')}</section>` : '');
  const is = (r) => all.filter((p) => relOf(p) === r), friends = is('mutual'), s = CIRCLE.q && strangerIn(CIRCLE.q), stranger = !!s;
  const html = (stranger ? `<section><div class="cp new" data-who="${esc(s)}"><button class="cpm"><span class="cf">${sigilFace(s)}</span><span class="cpt"><b>${esc(s)}</b></span></button>${me?.pals ? `<button class="primary cadd" data-do="add">Add pal</button>` : ''}<button class="cadd" data-do="watch" title="Get a notification when it goes quiet, comes back, or changes on Azimuth">Watch</button></div></section>` : '')
    + (CIRCLE.tag === STAR ? part('Watching', all.sort((a, b) => (b.status === 'live') - (a.status === 'live') || nm(a, b)), test) : part('Added you', is('asks').sort(late)) + part('Online', friends.filter((p) => p.status === 'live').sort(nm)) + part('Away', friends.filter((p) => p.status !== 'live').sort(late))
    + part('You added', is('sent').sort(late)) + part('Also watching', is('watch').sort(nm), test));
  const none = !CIRCLE.read ? '' : !me?.pals ? `<div class="empty">%pals isn't running. Install it with <code>|install ~paldev %pals</code></div>` : CIRCLE.q || CIRCLE.tag ? '<div class="empty">Nobody by that name. Enter a whole ship name to add it.</div>' : '<div class="empty">No pals yet. Enter a ship name above to add one.</div>';
  const out = (me && !me.pals && CIRCLE.read && html ? none : '') + (html || none);
  if (CIRCLE.list === out) return; const first = !CIRCLE.seen; CIRCLE.list = out; CIRCLE.seen = CIRCLE.read > 0;
  // rows slide from where they were, and new ones fade in; only those you can see
  const top = el.scrollTop, tall = el.clientHeight, was = new Map([...el.querySelectorAll('.cp')].map((e) => [e.dataset.who, e.offsetTop]));
  el.innerHTML = out; el.scrollTop = top; if (first || reduceMotion || !tall) return;
  for (const [e, y, from] of [...el.querySelectorAll('.cp')].map((e) => [e, e.offsetTop, was.get(e.dataset.who)])) {
    const near = (v) => v > top - 60 && v < top + tall; if (!near(y) && !(from != null && near(from)) || from === y) continue;
    if (from == null) fadeIn(e); else stir(e, [{ translate: `0 ${Math.max(-tall, Math.min(tall, from - y))}px` }, { translate: '0 0' }], 320);
  }
}

// ---------------------------------------------------------------- one person

async function openPerson(ship) {
  CIRCLE.sel = ship; CIRCLE.extra = null; CIRCLE.card = null; circleSideState();
  const turned = $('ccard').hidden === !!ship; $('ccard').hidden = !ship; $('croster').hidden = !!ship; fadeIn(ship ? $('ccard') : turned ? $('croster') : null, 200);
  if (!ship) { placePeople(); return; }
  if (!CIRCLE.who.has(ship)) {
    $('ccard').innerHTML = `<button class="cback" data-do="back">${backText()}</button><div class="empty">Looking up ${esc(ship)}</div>`;
    try { const d = await cget('/ship/' + ship); if (CIRCLE.sel !== ship) return; CIRCLE.extra = d; } catch { if (CIRCLE.sel === ship) $('ccard').innerHTML = `<button class="cback" data-do="back">${backText()}</button><div class="empty">There's no ship called ${esc(ship)}</div>`; return; }
  }
  placePeople(); drawPerson(); $('ccard').scrollTop = 0;
  const p = whoIs(ship);
  if (!PROFS.get(ship)?.p) { // the same look-up as the map's panel, which follows panelFor
    panelFor = ship; await loadProfile(p); if (CIRCLE.sel === ship) { drawPerson(); placePeople(); }
  }
}
const whoIs = (ship) => CIRCLE.who.get(ship) || (CIRCLE.extra?.ship === ship ? CIRCLE.extra : null);
function drawPerson() {
  const ship = CIRCLE.sel, p = whoIs(ship), el = $('ccard'); if (!p) return;
  const f = profOf(ship), rel = relOf(p), typing = document.activeElement?.id === 'ctagin' ? $('ctagin').value : null;
  const says = { mutual: 'Mutual pals', asks: 'Added you', sent: sentText(p), watch: '' }[rel];
  const html = `<button class="cback" data-do="back">${backText()}</button>
    <div class="cwho ${p.status || 'none'}"><span class="cf">${faceOf(ship)}</span><h2>${esc(f.name || ship)}</h2>${f.name && f.name !== ship ? `<button class="cship" data-do="copy" title="Copy">${esc(ship)}</button>` : ''}
      <div class="sub">${dot(p.status)}<span>${esc([p.kind, p.status === 'live' ? 'online' : p.last ? 'heard ' + ago(p.last) : statusText(p.status), says].filter(Boolean).join(' · '))}</span></div>${f.status ? `<div class="cstat">${esc(f.status)}</div>` : ''}</div>
    ${f.bio ? `<p class="prbio all">${linked(f.bio)}</p>` : ''}
    <div class="actrow">${me?.pals && !p.target ? `<button class="primary${me?.groups ? '' : ' wide'}" data-do="add">${p.leech ? 'Add back' : 'Add pal'}</button>` : ''}${me?.groups ? `<button class="${p.target || !me?.pals ? 'primary wide' : ''}" data-do="message">Message</button>` : ''}
      <button class="${p.watched ? 'won' : ''}" data-do="${p.watched ? 'unwatch' : 'watch'}" title="Get a notification when it goes quiet, comes back, or changes on Azimuth">${p.watched ? '★ Watching' : '☆ Watch'}</button><button data-do="map">On the map</button></div>
    ${p.target && me?.pals ? `<div class="cedit">${(p.tags || []).map((t) => `<span class="ctag">${esc(t)}<button data-do="untag" data-tag="${esc(t)}" aria-label="Remove the tag ${esc(t)}">✕</button></span>`).join('')}<form id="ctagf"><input id="ctagin" list="ctagl" placeholder="+ tag" maxlength="40" spellcheck="false" autocapitalize="off" aria-label="Add a tag"></form><datalist id="ctagl">${[...new Set([...CIRCLE.who.values()].flatMap((x) => x.tags || []))].filter((t) => !(p.tags || []).includes(t)).map((t) => `<option value="${esc(t)}">`).join('')}</datalist></div>
      <button class="cdrop" data-do="remove">Remove pal</button>` : ''}`;
  if (CIRCLE.card === html) return; const same = CIRCLE.cardOf === ship && CIRCLE.card, had = same && new Set([...el.querySelectorAll('.cedit [data-tag]')].map((e) => e.dataset.tag)), bio = same && el.querySelector('.prbio');
  CIRCLE.card = html; CIRCLE.cardOf = ship; el.innerHTML = html;
  if (same) { for (const e of el.querySelectorAll('.cedit [data-tag]')) if (!had.has(e.dataset.tag)) fadeIn(e.parentNode); if (!bio) fadeIn(el.querySelector('.prbio')); }
  const t = $('ctagf'); if (!t) return;
  t.onsubmit = (e) => { e.preventDefault(); circleDo('tagit', ship, $('ctagin')); };
  if (typing != null) { $('ctagin').value = typing; $('ctagin').focus(); }
}

// ---------------------------------------------------------------- doing things

let noteT = 0;
function circleNote(text, undo) {
  const el = $('cnote'); clearTimeout(noteT); el.innerHTML = `<div class="toast">${esc(text)}${undo ? '<button>Undo</button>' : ''}</div>`;
  if (undo) el.querySelector('button').onclick = () => { el.innerHTML = ''; undo(); };
  noteT = setTimeout(() => { el.innerHTML = ''; }, undo ? 8000 : 3500);
}
const cleanTag = (t) => t.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_.~]/g, '').replace(/^~?\.+$/, '');
async function circleCall(path, method) {
  const r = await fetch(API + path, { method, credentials: 'include' }).catch(() => null);
  if (!r || !r.ok) { circleNote(r?.status === 403 ? 'Log in first' : r?.status === 400 ? "That isn't a ship name" : "That didn't work"); return false; }
  return true;
}
async function circleDo(what, ship, el) {
  if (what === 'side') return circleSideFlip();
  const p = whoIs(ship), name = ship && nameOf(ship);
  // show it at once, then read what the ship says
  const settle = async () => { CIRCLE.seq++; cache.delete('/pals'); cache.delete('/ship/' + ship); CIRCLE.list = null; drawCircle(); await new Promise((ok) => setTimeout(ok, 900)); await readCircle().catch(() => {}); };
  const keep = async (more) => { const q = p || await cget('/ship/' + ship).catch(() => ({ ship })); const n = { tags: [], ...q, ...more }; CIRCLE.who.set(ship, n); if (CIRCLE.extra?.ship === ship) CIRCLE.extra = null; const m = T?.byName.get(ship); if (m && 'target' in more) { m.target = more.target; prep(m); sky.dirty = true; } return n; };
  if (what === 'back') return openPerson(null);
  if (what === 'tag') { CIRCLE.tag = CIRCLE.tag === el.dataset.tag ? null : el.dataset.tag; if (CIRCLE.sel) openPerson(null); return drawCircle(); }
  if (what === 'message') return message(ship);
  if (what === 'map') { wantInfo = true; return goTo('#/' + ship); }
  if (what === 'copy') return circleNote(await copyText(ship) ? ship + ' copied' : "Couldn't copy it");
  if (what === 'test') return void (await circleCall('/watch-test', 'POST') && circleNote('Sent: look in your notifications'));
  if (what === 'add') {
    if (el) el.disabled = true;
    if (!await circleCall('/pal/' + ship, 'POST')) { if (el) el.disabled = false; return; }
    const n = await keep({ target: true, palAck: null }); circleNote(isFriend(n) ? `You and ${name} are mutual pals` : `Asked ${name} to be pals`);
    if (!CIRCLE.sel && CIRCLE.q) { $('cq').value = CIRCLE.q = ''; } return settle();
  }
  if (what === 'remove') {
    const tags = p.tags || []; if (!await circleCall('/pal/' + ship, 'DELETE')) return;
    await keep({ target: false, tags: [] }); if (!p.leech && !p.watched) { CIRCLE.who.delete(ship); openPerson(null); }
    circleNote(`Removed ${name}`, async () => { if (!await circleCall('/pal/' + ship, 'POST')) return; for (const t of tags) { await new Promise((ok) => setTimeout(ok, 300)); await circleCall(`/pal/${ship}/${encodeURIComponent(t)}`, 'POST'); } CIRCLE.who.set(ship, { ...p, target: true, tags }); settle(); });
    return settle();
  }
  if (what === 'watch' || what === 'unwatch') {
    const on = what === 'watch'; if (!await circleCall('/watch/' + ship, on ? 'POST' : 'DELETE')) return;
    WATCHED = WATCHED || new Set(); on ? WATCHED.add(ship) : WATCHED.delete(ship); const n = await keep({ watched: on });
    if (!on && !n.target && !n.leech) { CIRCLE.who.delete(ship); if (CIRCLE.sel === ship) openPerson(null); }
    if (on && !CIRCLE.sel && CIRCLE.q) { $('cq').value = CIRCLE.q = ''; }
    circleNote(on ? `Watching ${name}` : `Stopped watching ${name}`); return settle();
  }
  if (what === 'tagit' || what === 'untag') {
    const on = what === 'tagit', t = on ? cleanTag(el.value) : el.dataset.tag; if (!t) return; if (on) el.value = '';
    if (on && (p.tags || []).includes(t)) return;
    if (!await circleCall(`/pal/${ship}/${encodeURIComponent(t)}`, on ? 'POST' : 'DELETE')) return;
    await keep({ tags: on ? [...(p.tags || []), t].sort() : p.tags.filter((x) => x !== t) }); return settle();
  }
}
