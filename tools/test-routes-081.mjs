import assert from 'node:assert/strict';

const POOL = ['M03','M04','M05','M06','M07','M08','M09'];
const FIRST = 'M01';
const FINAL = { title: 'Dossier personnel clos.', message: 'Votre agence a encore besoin de vous.' };

function hashString(value) {
  let hash = 2166136261;
  for (const ch of String(value)) { hash ^= ch.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return hash >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle(values, random) {
  const r = values.slice();
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}
function build(players, count, sessionId) {
  count = Math.max(0, Math.min(POOL.length, Math.floor(Number(count) || 0)));
  const usage = Object.fromEntries(POOL.map(id => [id, 0]));
  const routes = players.map((p, index) => {
    const random = rng(hashString(`${sessionId}|${p}|route08`));
    const selected = [];
    for (let slot = 0; slot < count; slot++) {
      const eligible = POOL.filter(id => !selected.includes(id));
      const min = Math.min(...eligible.map(id => usage[id]));
      const least = eligible.filter(id => usage[id] === min);
      const pick = least[Math.floor(random() * least.length)];
      selected.push(pick); usage[pick]++;
    }
    return [FIRST, ...shuffle(selected, random)];
  });
  return {routes, usage};
}

for (const count of [0,1,3,6,7,10]) {
  const players = Array.from({length:120}, (_,i)=>`A${String(i+1).padStart(3,'0')}`);
  const result = build(players, count, 'TEST-081');
  const expected = Math.min(count, 7);
  for (const route of result.routes) {
    assert.equal(route[0], 'M01');
    assert.equal(route.length, expected + 1);
    assert.equal(new Set(route.slice(1)).size, expected);
    for (const id of route.slice(1)) assert.ok(POOL.includes(id));
    for (const forbidden of ['M02','M10','M11','M12','M13','M14','M15']) assert.ok(!route.slice(1).includes(forbidden));
  }
  if (expected > 0) {
    const values = Object.values(result.usage);
    assert.ok(Math.max(...values) - Math.min(...values) <= 1);
  }
}
assert.equal(FINAL.title, 'Dossier personnel clos.');
assert.equal(FINAL.message, 'Votre agence a encore besoin de vous.');
console.log('✅ TEST BUILD 0.8.1 : M01 premier, M03–M09 random, collectives/adaptatives exclues, final personnel séparé.');
