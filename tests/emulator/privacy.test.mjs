import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, collection, query, where, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

const projectId = 'demo-spy-release-ci';
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Local emulator required. No production fallback.');
if (process.env.GCLOUD_PROJECT !== projectId) throw new Error('Only the isolated demo project is accepted.');
const base = 'sessions/test-session';
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8080,
    rules: fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') } });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  // Test fixture setup against localhost only, using Firebase's documented test API.
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const rows = {
      'agencies/SIS': { approachPhrase: 'SYNTHETIC SIS PHRASE' },
      'agencies/CIA': { approachPhrase: 'SYNTHETIC CIA PHRASE' },
      'runtime/active': { sessionId: 'test-session', status: 'RUNNING' },
      [base]: { participationMode: 'EXPLICIT_V1', participationSchemaVersion: 1, status: 'RUNNING', checkmateLetters: { version: 1, completionPolicy: 'TREATED' } },
      [base + '/players/a']: { uid: 'alice', agencyId: 'SIS', participation: { status: 'ACTIVE' }, protocol: { approachPhrase: 'SYNTHETIC SIS PHRASE' } },
      [base + '/players/b']: { uid: 'bob', agencyId: 'SIS', participation: { status: 'ACTIVE' } },
      [base + '/players/c']: { uid: 'carol', agencyId: 'CIA', participation: { status: 'ACTIVE' }, protocol: { approachPhrase: 'SYNTHETIC CIA PHRASE' } },
      [base + '/players/a/notifications/M12_LETTER']: { letter: 'A', position: 1, read: false },
      [base + '/players/b/notifications/M12_LETTER']: { letter: 'B', position: 2, read: false },
      [base + '/admin/collectedInfo']: { phrases: ['SYNTHETIC CIA PHRASE'] },
      [base + '/admin/checkmateConfig']: { seed: 'SYNTHETIC TEST VALUE' },
      [base + '/admin/checkmateLetters']: { entries: { a: { letter: 'A' }, b: { letter: 'B' } } },
      [base + '/scores/SIS']: { score: 10, personalPoints: 500, agencyBonus: -490 },
      [base + '/agencyMissions/M12-SIS']: { status: 'LOCKED', agencyId: 'SIS' },
      [base + '/checkmateAwards/SIS']: { version: 1, points: 300 },
      [base + '/agencyMissions/M11-CIA']: { agencyId: 'CIA', status: 'ACTIVE', assignments: { c: { locationId: 'D01' } } },
      [base + '/agencyAccess/alice']: { version: 1, playerId: 'a', agencyId: 'SIS' },
      [base + '/agencyAccess/bob']: { version: 1, playerId: 'b', agencyId: 'SIS' },
      [base + '/agencyAccess/carol']: { version: 1, playerId: 'c', agencyId: 'CIA' }
    };
    for (const [path, value] of Object.entries(rows)) await setDoc(doc(db, path), value);
  });
});
const client = (uid, claims = {}) => env.authenticatedContext(uid, claims).firestore();
test('Rules: protocols are organizer-only; players read only their own dossier', async () => {
  const alice = client('alice'), organizer = client('org', { organizer: true });
  await assertFails(getDoc(doc(alice, 'agencies/CIA')));
  await assertFails(getDoc(doc(alice, 'agencies/SIS')));
  await assertFails(getDocs(collection(alice, 'agencies')));
  await assertSucceeds(getDoc(doc(organizer, 'agencies/CIA')));
  await assertSucceeds(getDoc(doc(alice, base + '/players/a')));
  await assertFails(getDoc(doc(alice, base + '/players/c')));
});
test('Rules: private references and the complete letter registry cannot be read by browser clients', async () => {
  for (const db of [client('alice'), client('bob'), client('carol'), client('org', { organizer: true }), env.unauthenticatedContext().firestore()]) {
    for (const suffix of ['admin/collectedInfo', 'admin/checkmateConfig', 'admin/checkmateLetters']) await assertFails(getDoc(doc(db, base + '/' + suffix)));
    await assertFails(getDocs(collection(db, base + '/admin')));
  }
});
test('Rules: letter notifications are private to the owner and organizer, not teammates', async () => {
  await assertSucceeds(getDoc(doc(client('alice'), base + '/players/a/notifications/M12_LETTER')));
  await assertSucceeds(getDoc(doc(client('org', { organizer: true }), base + '/players/a/notifications/M12_LETTER')));
  for (const uid of ['bob', 'carol']) await assertFails(getDoc(doc(client(uid), base + '/players/a/notifications/M12_LETTER')));
});
test('Rules: browser clients cannot write scores, completion, registry or final receipts', async () => {
  for (const db of [client('alice'), client('org', { organizer: true })]) {
    for (const suffix of ['scores/SIS', 'players/a', 'agencyMissions/M12-SIS', 'checkmateAwards/SIS', 'admin/checkmateLetters']) {
      await assertFails(setDoc(doc(db, base + '/' + suffix), { score: 999, status: 'COMPLETE' }));
    }
  }
});
test('Rules: owner-filtered roster query works but whole-roster and teammate queries fail', async () => {
  const db = client('alice');
  await assertFails(getDocs(collection(db, base + '/players')));
  await assertFails(getDocs(query(collection(db, base + '/players'), where('agencyId', '==', 'SIS'))));
  const mine = await assertSucceeds(getDocs(query(collection(db, base + '/players'), where('uid', '==', 'alice'))));
  assert.equal(mine.size, 1);
});
test('Rules: terminal recovery immediately removes old-owner access to dossier and letter', async () => {
  await env.withSecurityRulesDisabled(context => updateDoc(doc(context.firestore(), base + '/players/a'), { uid: 'replacement' }));
  await assertFails(getDoc(doc(client('alice'), base + '/players/a')));
  await assertFails(getDoc(doc(client('alice'), base + '/players/a/notifications/M12_LETTER')));
  await assertSucceeds(getDoc(doc(client('replacement'), base + '/players/a')));
  await assertSucceeds(getDoc(doc(client('replacement'), base + '/players/a/notifications/M12_LETTER')));
});
test('Rules: safe scores/session mode are readable to authenticated users; unauthenticated reads fail', async () => {
  await assertSucceeds(getDoc(doc(client('alice'), base)));
  await assertSucceeds(getDoc(doc(client('alice'), base + '/scores/SIS')));
  for (const path of [base, base + '/scores/SIS', 'runtime/active']) await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), path)));
});

test('Rules: an agent reads only their own agency missions, both direct documents and filtered realtime-compatible queries', async () => {
  const db = client('alice');
  await assertSucceeds(getDoc(doc(db, base + '/agencyMissions/M12-SIS')));
  const own = await assertSucceeds(getDocs(query(collection(db, base + '/agencyMissions'), where('agencyId', '==', 'SIS'))));
  assert.equal(own.size, 1);
  await assertFails(getDoc(doc(db, base + '/agencyMissions/M11-CIA')));
  await assertFails(getDocs(query(collection(db, base + '/agencyMissions'), where('agencyId', '==', 'CIA'))));
  await assertFails(getDocs(collection(db, base + '/agencyMissions')));
  await assertFails(getDoc(doc(client('unregistered'), base + '/agencyMissions/M12-SIS')));
  assert.equal((await assertSucceeds(getDocs(collection(client('org', { organizer: true }), base + '/agencyMissions')))).size, 2);
});
test('Rules: clients cannot read or forge access grants, including organizer clients', async () => {
  for (const db of [client('alice'), client('org', { organizer: true })]) {
    await assertFails(getDoc(doc(db, base + '/agencyAccess/alice')));
    await assertFails(setDoc(doc(db, base + '/agencyAccess/alice'), { version: 1, playerId: 'c', agencyId: 'CIA' }));
  }
});
test('Rules: an old grant stops working immediately when its card departs or changes owner', async () => {
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), base + '/players/a'), { 'participation.status': 'LEFT' }));
  await assertFails(getDoc(doc(client('alice'), base + '/agencyMissions/M12-SIS')));
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), base + '/players/a'), { 'participation.status': 'ACTIVE', uid: 'replacement' }));
  await assertFails(getDoc(doc(client('alice'), base + '/agencyMissions/M12-SIS')));
  await assertFails(getDoc(doc(client('replacement'), base + '/agencyMissions/M12-SIS')));
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), base + '/agencyAccess/replacement'), { version: 1, playerId: 'a', agencyId: 'SIS' }));
  await assertSucceeds(getDoc(doc(client('replacement'), base + '/agencyMissions/M12-SIS')));
});
test('Rules: session boundaries and a forged grant-to-agency mismatch do not authorize opposing missions', async () => {
  await env.withSecurityRulesDisabled(async c => {
    await setDoc(doc(c.firestore(), base + '/agencyAccess/alice'), { version: 1, playerId: 'a', agencyId: 'CIA' });
    await setDoc(doc(c.firestore(), 'sessions/other'), { status: 'RUNNING' });
    await setDoc(doc(c.firestore(), 'sessions/other/agencyMissions/M11-SIS'), { agencyId: 'SIS', status: 'ACTIVE' });
  });
  await assertFails(getDoc(doc(client('alice'), base + '/agencyMissions/M11-CIA')));
  await assertFails(getDoc(doc(client('alice'), 'sessions/other/agencyMissions/M11-SIS')));
});

async function lightFixture(revealAt = 0) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const [path, value] of Object.entries({
      'lightEvents/event': {revealAt, privateValue: 'private'},
      'lightEvents/event/public/info': {title: 'Light'},
      'lightEvents/event/public/results': {ranking: []},
      'lightEvents/event/public/secret': {secret: 'private'},
      'lightEvents/event/boards/SIS': {board: []},
      'lightEvents/event/boards/CIA': {board: []},
      'lightEvents/event/access/alice': {agencyId: 'SIS', present: true},
      'lightEvents/event/access/bob': {agencyId: 'SIS', present: false}
    })) await setDoc(doc(db,path),value);
  });
}
test('Light preserved: public info/results readable anonymously, private data and all writes denied', async () => {
  await lightFixture();
  const db = env.unauthenticatedContext().firestore();
  for (const view of ['info','results']) await assertSucceeds(getDoc(doc(db,'lightEvents/event/public/'+view)));
  for (const path of ['lightEvents/event','lightEvents/event/public/secret','lightEvents/event/access/alice']) await assertFails(getDoc(doc(db,path)));
  for (const db of [client('alice',{email_verified:true}),client('org',{organizer:true})]) {
    for (const path of ['lightEvents/event/public/info','lightEvents/event/boards/SIS','lightEvents/event/access/alice']) await assertFails(setDoc(doc(db,path),{forged:true}));
  }
});
test('Light preserved: only present verified agency member can read revealed own board', async () => {
  await lightFixture();
  await assertSucceeds(getDoc(doc(client('alice',{email_verified:true}),'lightEvents/event/boards/SIS')));
  await assertFails(getDoc(doc(client('alice',{email_verified:true}),'lightEvents/event/boards/CIA')));
  for (const db of [client('alice',{email_verified:false}),client('bob',{email_verified:true}),client('outsider',{email_verified:true}),env.unauthenticatedContext().firestore()]) await assertFails(getDoc(doc(db,'lightEvents/event/boards/SIS')));
});
test('Light preserved: board inaccessible before reveal time, even to valid member', async () => {
  await lightFixture(Date.now()+3600000);
  await assertFails(getDoc(doc(client('alice',{email_verified:true}),'lightEvents/event/boards/SIS')));
});
test('Classic and Light grants do not authorize each other', async () => {
  await lightFixture();
  await assertFails(getDoc(doc(client('alice',{email_verified:true}),'sessions/other/agencyMissions/M11-SIS')));
  await assertFails(getDoc(doc(client('carol',{email_verified:true}),'lightEvents/event/boards/CIA')));
});
