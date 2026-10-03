import assert from 'node:assert/strict';

const POOL = ["M03", "M04", "M05", "M06", "M07", "M08", "M09", "M13", "M14", "M15"];
const FIXED_FIRST = "M01";
const FIXED_LAST = "M12";

function hashString(value) {
  let hash = 2166136261;
  for (const ch of String(value)) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(values, random) {
  const r = values.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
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
    return [FIXED_FIRST, ...shuffle(selected, random), FIXED_LAST];
  });
  return { routes, usage };
}

for (const count of [0, 1, 3, 6, 10]) {
  const players = Array.from({length: 120}, (_, i) => `A${String(i+1).padStart(3,'0')}`);
  const result = build(players, count, 'TEST-SESSION');
  assert.equal(result.routes.length, 120);
  for (const route of result.routes) {
    assert.equal(route[0], 'M01');
    assert.equal(route.at(-1), 'M12');
    assert.equal(route.length, count + 2);
    assert.equal(new Set(route.slice(1,-1)).size, count);
    for (const id of route.slice(1,-1)) assert.ok(POOL.includes(id));
    for (const collective of ['M02','M10','M11','M12']) assert.ok(!route.slice(1,-1).includes(collective));
  }
  if (count > 0) {
    const values = Object.values(result.usage);
    assert.ok(Math.max(...values) - Math.min(...values) <= 1, `déséquilibre pour count=${count}`);
  }
}

const a = build(['007','008','009','010'], 6, 'SAME');
const b = build(['007','008','009','010'], 6, 'SAME');
assert.deepEqual(a, b, 'la génération doit être reproductible pour une même session');

console.log('✅ TEST BUILD 0.8 : routes 0/1/3/6/10, unicité, exclusions, équilibrage et déterminisme OK.');
