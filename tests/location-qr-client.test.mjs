import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Pack = require('../functions/lib/location-qr-pack.js');
const source = fs.readFileSync(new URL('../public/location-qr.js', import.meta.url), 'utf8');
const ORIGIN = 'https://demo-spy-qr.web.app';
const TOKEN = 'L1_' + 'ab12'.repeat(16); // Public test fixture, never install this key.
const secure = (loc = 'D02', token = TOKEN) => `${ORIGIN}/?loc=${loc}#locationToken=${token}`;
const plain = v => JSON.parse(JSON.stringify(v));
function setup(href = ORIGIN + '/', brokenHistory = false) {
  const location = new URL(href), replaced = [], forbidden = [];
  const history = { state: { keep: true }, replaceState(state, title, target) {
    if (brokenHistory) throw new Error('history unavailable');
    replaced.push({ state, title, target }); location.href = new URL(target, location).href;
  }};
  const trap = new Proxy({}, { get(_, key) { forbidden.push(key); throw new Error('Storage must not be used'); } });
  const ctx = vm.createContext({ URL, URLSearchParams, location, history, localStorage: trap, sessionStorage: trap,
    fetch() { forbidden.push('fetch'); }, console: { log() { forbidden.push('log'); }, error() { forbidden.push('error'); } } });
  vm.runInContext(source, ctx);
  return { api: ctx.SpyLocationQr, ctx, location, replaced, forbidden };
}
test('Location QR client: full proof is parsed intact and fields are immutable', () => {
  const h = setup(), result = h.api.parse(secure(), ORIGIN);
  assert.deepEqual(plain(result), { locationId: 'D02', locationToken: TOKEN }); assert.ok(Object.isFrozen(result));
});
test('Location QR client: both Firebase aliases of the same project are accepted', () => {
  const h = setup(); const url = secure().replace('.web.app', '.firebaseapp.com');
  assert.equal(h.api.parse(url, ORIGIN).locationToken, TOKEN);
  assert.equal(h.api.parse(secure(), ORIGIN.replace('.web.app', '.firebaseapp.com')).locationToken, TOKEN);
});
test('Location QR client: legacy decoded IDs and existing location URLs contain no synthetic proof', () => {
  const h = setup(); for (const raw of ['D02', 'd02', ORIGIN + '/?loc=D02', '?loc=D02', ORIGIN + '/index.html?loc=D02']) {
    assert.deepEqual(plain(h.api.parse(raw, ORIGIN)), { locationId: 'D02' });
  }
});
for (const [label, raw] of Object.entries({
  truncated: secure('D02', TOKEN.slice(0,-1)), uppercase: secure('D02', TOKEN.toUpperCase()),
  empty: secure('D02',''), whitespace: secure('D02', TOKEN + '%20'), wrongPrefix: secure('D02', TOKEN.replace('L1_', 'L2_')),
  doubleToken: secure() + '&locationToken=' + TOKEN, duplicateLocation: secure().replace('?loc=D02','?loc=D02&loc=D03'),
  queryToken: `${ORIGIN}/?loc=D02&locationToken=${TOKEN}`, both: secure().replace('?loc=D02','?loc=D02&locationToken='+TOKEN),
  missingLoc: `${ORIGIN}/#locationToken=${TOKEN}`, agentAndLoc: secure().replace('?loc=D02','?t=AgentOpaqueToken&loc=D02'),
  missionInjection: secure() + '&missionId=M05', nonTokenHash: ORIGIN+'/?loc=D02#anything',
  foreignProject: secure().replace('demo-spy-qr','another-project'), foreignHost: secure().replace('.web.app','.example.com'),
  http: secure().replace('https:','http:'), authHost: secure().replace('https://','https://person:pass@'),
  path: secure().replace('/?loc','/not-app/?loc'), badId: secure('D02/extra'), rawToken: TOKEN,
  rawGarbage: 'SOMEWHERE/D02/OTHER', agentOnly: ORIGIN+'/?t=AgentOpaqueToken',
  malformedEncoding: secure('D02','%ZZ'), excessive: 'x'.repeat(3000)
})) test('Location QR client: '+label+' cannot silently degrade to a location-only scan', () => {
  const h = setup(); assert.equal(h.api.parse(raw, ORIGIN), null);
});
test('Location QR client: parser rejects objects without coercing or reflecting them', () => {
  const h = setup(); for(const raw of [null, {}, 2, [secure()]]) assert.equal(h.api.parse(raw,ORIGIN),null);
  assert.throws(() => h.api.fields({locationId:'D02',locationToken:[TOKEN]}), e=>!e.message.includes(TOKEN));
  assert.throws(() => h.api.fields({locationId:'D02',locationToken:undefined}));
  assert.throws(() => h.api.fields({locationId:'D02',locationToken:TOKEN,missionId:'M11'}));
});
test('Location QR client: startup removes the proof before exposing it once to app initialization', () => {
  const h = setup(secure()); assert.equal(h.location.hash,''); assert.equal(h.location.href, ORIGIN+'/?loc=D02');
  assert.equal(h.replaced.length,1); assert.deepEqual(h.replaced[0].state,{keep:true});
  const entry=h.api.takeEntry(); assert.equal(entry.scan.locationToken,TOKEN); assert.equal(entry.error,null);
  assert.deepEqual(plain(h.api.takeEntry()),{scan:null,error:null}); assert.deepEqual(h.forbidden,[]);
});
test('Location QR client: malformed fragment is scrubbed and yields a generic error, never a downgraded scan', () => {
  const h=setup(secure('D02',TOKEN+'broken'));const entry=h.api.takeEntry();assert.equal(entry.scan,null);
  assert.ok(entry.error);assert.equal(entry.error.includes(TOKEN),false);assert.equal(h.location.hash,'');assert.deepEqual(h.forbidden,[]);
});
test('Location QR client: proof accidentally in query is removed and refused', () => {
  const h=setup(`${ORIGIN}/?loc=D02&locationToken=${TOKEN}`);assert.equal(h.location.search,'?loc=D02');
  assert.equal(h.api.takeEntry().scan,null);assert.deepEqual(h.forbidden,[]);
});
test('Location QR client: agent-only URL and normal hash are untouched', () => {
  const h=setup(ORIGIN+'/?t=AbCdCaseSensitiveAgent#mission');assert.equal(h.replaced.length,0);
  assert.equal(h.location.search,'?t=AbCdCaseSensitiveAgent');assert.equal(h.location.hash,'#mission');assert.equal(h.api.takeEntry().scan,null);
});
test('Location QR client: history failure stops capture rather than processing a secret still in the address', () => {
  const h=setup(secure(),true),entry=h.api.takeEntry();assert.equal(entry.scan,null);assert.ok(entry.error);assert.ok(!entry.error.includes(TOKEN));assert.deepEqual(h.forbidden,[]);
});
test('Location QR client: refreshing a scrubbed page does not recover the key from browser storage', () => {
  const first=setup(secure());first.api.takeEntry();const second=setup(first.location.href);
  assert.deepEqual(plain(second.api.takeEntry().scan),{locationId:'D02'});assert.deepEqual(second.forbidden,[]);
});
test('Location QR client: all ten URLs from the actual offline preparer retain the exact proof', () => {
  const rows=Pack.IDS.map(locationId=>({locationId,name:'Lieu '+locationId}));
  const pack=Pack.preparePack(Pack.makeDescriptor('demo-spy-qr',rows),'unit-pack');
  const manifest=Pack.toManifest(pack);
  for(const entry of pack.entries){const h=setup(entry.url),captured=h.api.takeEntry();
    assert.deepEqual(plain(captured.scan),{locationId:entry.locationId,locationToken:entry.token});
    assert.ok(!h.location.href.includes(entry.token));assert.ok(!JSON.stringify(manifest).includes(entry.token));assert.deepEqual(h.forbidden,[]);
  }
});
test('Location QR client: initializer loads before Firebase SDK and application code', () => {
  const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  const parser=html.indexOf('src="/location-qr.js"');assert.ok(parser>0);
  assert.ok(parser<html.indexOf('firebase-app-compat.js'));assert.ok(parser<html.indexOf('src="/app.js"'));
});
