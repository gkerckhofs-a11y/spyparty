import assert from 'node:assert/strict';

const POOL = ['M03','M04','M05','M06','M07','M08','M09'];
const FIRST = 'M01';
const FORBIDDEN = ['M02','M10','M11','M12','M13','M14','M15'];

function clamp(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 6;
  return Math.max(0, Math.min(POOL.length, Math.floor(n)));
}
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
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(values, random) {
  const out = values.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function build(players, requestedCount, sessionId) {
  const count = clamp(requestedCount);
  const poolSize = POOL.length;
  const usage = Object.fromEntries(POOL.map(id => [id, 0]));
  const slotUsage = Array.from({length: count}, () => Object.fromEntries(POOL.map(id => [id, 0])));
  const ordered = players.slice().sort((a,b) => String(a).localeCompare(String(b), undefined, {numeric:true}));
  const missionRandom = rng(hashString(`${sessionId}|missions|route082`));
  const playerRandom = rng(hashString(`${sessionId}|players|route082`));
  const missionOrder = shuffle(POOL, missionRandom);
  const playerOrder = shuffle(ordered, playerRandom);
  const step = poolSize > 1 ? 1 + Math.floor(missionRandom() * (poolSize - 1)) : 1;
  const rank = new Map(playerOrder.map((p,i)=>[p,i]));
  const routes = ordered.map((p,i) => {
    const r = rank.has(p) ? rank.get(p) : i;
    const selected = [];
    for (let slot=0; slot<count; slot++) {
      const id = missionOrder[(r + slot * step) % poolSize];
      selected.push(id);
      usage[id]++;
      slotUsage[slot][id]++;
    }
    return [FIRST, ...selected];
  });
  return {routes, usage, slotUsage, step, missionOrder};
}

// Invariants générales.
for (const playerCount of [1,3,7,8,30,120]) {
  for (const requested of [0,1,3,6,7,10]) {
    const players = Array.from({length:playerCount},(_,i)=>`A${String(i+1).padStart(3,'0')}`);
    const result = build(players, requested, 'TEST-082');
    const expected = Math.min(requested, 7);

    for (const route of result.routes) {
      assert.equal(route[0], FIRST);
      assert.equal(route.length, expected + 1);
      assert.equal(new Set(route.slice(1)).size, expected, 'aucun doublon par joueur');
      for (const id of route.slice(1)) assert.ok(POOL.includes(id));
      for (const id of FORBIDDEN) assert.ok(!route.slice(1).includes(id));
    }

    for (const slotCounts of result.slotUsage) {
      const values = Object.values(slotCounts);
      assert.ok(Math.max(...values) - Math.min(...values) <= 1, 'chaque étape doit être équilibrée à ±1');
    }
  }
}

// Cas exact remonté : 3 agents ne doivent pas recevoir Dead Drop tous les trois au même rang.
for (const requested of [1,3,6,7]) {
  const result = build(['007','008','009'], requested, 'BUG-DEAD-DROP-082');
  const randomRoutes = result.routes.map(r => r.slice(1));
  for (let slot=0; slot<requested; slot++) {
    const column = randomRoutes.map(r => r[slot]);
    assert.equal(new Set(column).size, 3, `les 3 agents doivent avoir 3 missions différentes à l'étape ${slot+1}`);
    assert.ok(column.filter(x => x === 'M03').length <= 1, 'Dead Drop ne peut apparaître qu’une fois dans la même étape pour 3 agents');
  }
}

// 7 agents : chaque étape doit utiliser les 7 missions exactement une fois.
{
  const result = build(['001','002','003','004','005','006','007'], 7, 'SEVEN-082');
  for (const counts of result.slotUsage) {
    assert.deepEqual(Object.values(counts).sort((a,b)=>a-b), [1,1,1,1,1,1,1]);
  }
}

// Déterminisme : même session = même plan.
{
  const players = ['007','008','009','010','011'];
  assert.deepEqual(build(players, 6, 'SAME-SESSION'), build(players, 6, 'SAME-SESSION'));
}

console.log('✅ TEST BUILD 0.8.2 : distribution par étape équilibrée, 3 agents = 3 missions distinctes au même rang, aucun doublon joueur.');
