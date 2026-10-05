import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../public/agency-access.js', import.meta.url), 'utf8');
function fixture() {
  let current = { uid: 'u', sessionId: 's', playerId: 'p', agencyId: 'SIS' }, resolve, reject;
  const requests = [], subscriptions = [], errors = [];
  let removed = 0;
  const ctx = vm.createContext({}); vm.runInContext(source, ctx);
  const handle = ctx.SpyAgencyAccess.connect({ getContext: () => current,
    call: name => data => { requests.push({ name, data: JSON.parse(JSON.stringify(data)) }); return new Promise((a,b) => { resolve = a; reject = b; }); },
    subscribe: agencyId => { subscriptions.push(agencyId); return () => removed++; }, onError: e => errors.push(e) });
  return { handle, requests, subscriptions, errors, removed: () => removed,
    change: value => { current = { ...current, ...value }; }, fail: () => reject(new Error('PRIVATE SERVER ERROR')),
    respond: (overrides = {}) => resolve({ data: { ok: true, sessionId: 's', playerId: 'p', agencyId: 'SIS', ...overrides } }) };
}
test('Agency access UI: realtime query starts after verified ownership and uses only the verified agency', async () => {
  const h = fixture(); assert.deepEqual(h.subscriptions, []); assert.deepEqual(h.requests, [{ name: 'prepareAgencyMissionAccess', data: { sessionId: 's', playerId: 'p' } }]);
  h.respond(); await h.handle.ready; assert.deepEqual(h.subscriptions, ['SIS']);
  h.handle.dispose(); h.handle.dispose(); assert.equal(h.removed(), 1);
});
test('Agency access UI: network failure never falls back to a broad or unverified query', async () => {
  const h = fixture(); h.fail(); await h.handle.ready; assert.equal(h.subscriptions.length, 0);
  assert.equal(h.errors.length, 1); assert.ok(!h.errors[0].includes('PRIVATE')); h.handle.dispose();
});
test('Agency access UI: forged or incomplete response cannot subscribe to another agency', async () => {
  for (const response of [{ agencyId: 'CIA' }, { sessionId: 'other' }, { playerId: 'other' }, { ok: false }]) {
    const h = fixture(); h.respond(response); await h.handle.ready; assert.equal(h.subscriptions.length, 0); assert.equal(h.errors.length, 1); h.handle.dispose();
  }
});
test('Agency access UI: disposed terminal ignores a delayed grant response', async () => {
  const h = fixture(); h.handle.dispose(); h.respond(); await h.handle.ready;
  assert.equal(h.subscriptions.length, 0); assert.equal(h.errors.length, 0);
});
test('Agency access UI: account card agency and session changes suppress stale responses', async () => {
  for (const patch of [{ uid: 'other' }, { sessionId: 'other' }, { playerId: 'other' }, { agencyId: 'CIA' }]) {
    const h = fixture(); h.change(patch); h.respond(); await h.handle.ready; assert.equal(h.subscriptions.length, 0); assert.equal(h.errors.length, 0); h.handle.dispose();
  }
});
test('Agency access UI: actual player wiring uses filtered realtime queries and cleans up the access gate', () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(app.includes('SpyAgencyAccess.connect(')); assert.ok(app.includes('agencyAccess.dispose()'));
  assert.ok(app.includes('subscribe: agencyId => watch(sessionRef.collection("agencyMissions").where("agencyId", "==", agencyId)'));
  assert.ok(html.indexOf('src="/agency-access.js"') < html.indexOf('src="/app.js"'));
});
