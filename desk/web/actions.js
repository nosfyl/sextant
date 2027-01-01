// ships in Vantage's search: any ship by its whole name, the ones we know by a part of it.
// and "watch ~ship", or an ethereum address for what it owns
const API = '/apps/sextant/api', NAME = /^~(?:[a-z]{3}|[a-z]{6}(?:--?[a-z]{6})*)$/, RANK = { 4: 'galaxy', 7: 'star', 14: 'planet' };
const SAY = { live: 'online', dead: 'offline', unborn: 'pending' };
let known = new Map(), at = 0;
// pals and peers, read again when they're a quarter of an hour old. answers come from what's here
// already. peers a page at a time: a ship can know thousands, and it can't do anything else meanwhile
async function learn() {
  if (Date.now() - at < 9e5) return; at = Date.now();
  const get = async (p) => { const r = await fetch(API + p, { credentials: 'include' }); return r.ok && !r.redirected ? await r.json() || [] : []; };
  try {
    const now = new Map(), put = (l) => { for (const s of l) { now.set(s.ship, s); known.set(s.ship, s); } return l.length; };
    put(await get('/pals')); for (let n = 0; n < 8; n++) put((await get('/peers/lean/' + n)).filter((r) => !now.has(r[0])).map(([ship, status, last, , , sponsor]) => ({ ship, status, last, sponsor }))); for (const w of await get('/watch')) put([{ ...now.get(w.ship), ...w }]); known = now;
  } catch { at = Date.now() - 8.4e5; } // again in a minute
}
learn();
const show = (ship) => { const s = known.get(ship) || {}, pal = s.target || s.leech; return { title: ship, sub: [s.kind || RANK[ship.length] || (ship.length > 28 ? 'comet' : 'moon'), s.sponsor && s.sponsor !== ship && 'under ' + s.sponsor, SAY[s.status], pal && 'pal'].filter(Boolean).join(' · '), url: '/apps/sextant?info#/' + ship }; };
function find(q, max) {
  const raw = q.replace(/^~/, ''), out = [];
  for (const [ship, s] of known) { const i = ship.indexOf(raw, 1); if (i === 1 || i > 1 && raw.length > 3 && ship.length < 29) out.push([(i > 1 ? 10 : 0) + (s.target || s.leech ? 0 : 2) + (s.status === 'live' ? 0 : 1) + ship.length / 100, ship]); }
  return out.sort((a, b) => a[0] - b[0]).slice(0, max).map((x) => x[1]);
}

export default (q) => {
  learn(); const low = q.toLowerCase().trim(), m = low.match(/^watch\s+(~?[a-z-]+)$/);
  if (/^0x[0-9a-f]{40}$/.test(low)) return [{ title: low, sub: 'Ships it owns', url: '/apps/sextant#/owner/' + low }];
  if (m) {
    const ship = '~' + m[1].replace(/^~/, ''); if (!NAME.test(ship)) return find(ship, 5).map((s) => ({ title: 'watch ' + s, sub: '', fill: 'watch ' + s }));
    const call = async (method) => { const r = await fetch(`${API}/watch/${ship}`, { method, credentials: 'include' }); if (!r.ok) throw Error(r.status === 400 ? 'no such ship' : 'not saved'); };
    return [known.get(ship)?.watched ? { title: 'Stop watching ' + ship, sub: '', run: async () => { await call('DELETE'); at = 0; return { said: ship + ' isn’t watched any more', undo: () => call('POST') }; } }
      : { title: 'Watch ' + ship, sub: 'A notice when it comes or goes', run: async () => { await call('POST'); at = 0; return { said: 'Watching ' + ship, undo: () => call('DELETE') }; } }];
  }
  const hint = low.length > 1 && 'watch'.startsWith(low) ? [{ title: 'watch ~ship', sub: 'A notice when a ship comes or goes', fill: 'watch ~' }] : [];
  if (!/^~?[a-z-]+$/.test(low) || low.length < 3) return hint;
  const ships = find(low, 5), whole = low[0] === '~' ? low : '~' + low; // a bare word is only a ship if we know it: it may be anything
  if (NAME.test(low) || known.has(whole)) return [show(whole), ...ships.filter((s) => s !== whole).slice(0, 4).map(show), ...hint];
  return [...ships.map(show), ...hint];
};
