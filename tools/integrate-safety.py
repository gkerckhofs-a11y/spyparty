"""Apply reviewed splices only to exact source hashes. No network or Firebase.
Removed after the tested integration commit. Any mismatch stops all changes.
"""
from pathlib import Path
import hashlib
import json

PATCHES = json.loads(r'''
{
  "functions/index.js": {
    "before": "4ab571bb61d31ee3971dd846948df6dfdcc0cd08097e9d1c549384eef6ab6fd2",
    "after": "8bb58468302410e2dd00748880551c9d2c414d0bd184a13026b984f418c65286",
    "edits": [
      [1307,1307,"    if (state.status === \"COMPLETE\") {\n      result = { complete: true, alreadyComplete: true, completedCount: state.completedCount, total: state.totalAgents };\n      return;\n    }\n"],
      [1357,1358,"  if (result && result.complete && !result.alreadyComplete) {\n"],
      [1919,1919,"async function collectiveSessionInTransaction(tx, sessionRef) {\n  const [session, runtime] = await Promise.all([\n    tx.get(sessionRef), tx.get(db.collection(\"runtime\").doc(\"active\"))\n  ]);\n  if (!session.exists || session.data().status !== \"RUNNING\") return null;\n  if (registration.hasExplicitMode(session.data()) &&\n      (!runtime.exists || runtime.data().sessionId !== sessionRef.id || runtime.data().status !== \"RUNNING\")) return null;\n  return session.data();\n}\n\n"],
      [1920,1996,"  const sessionRef = db.collection(\"sessions\").doc(sessionId);\n  const m02Ref = sessionRef.collection(\"agencyMissions\").doc(`M02-${agencyId}`);\n  const m10Ref = sessionRef.collection(\"agencyMissions\").doc(`M10-${agencyId}`);\n  return db.runTransaction(async tx => {\n    const session = await collectiveSessionInTransaction(tx, sessionRef);\n    if (!session) return { ready: false, reason: \"NOT_RUNNING\" };\n    const [m02Snap, m10Snap] = await Promise.all([tx.get(m02Ref), tx.get(m10Ref)]);\n    if (!m02Snap.exists || !m10Snap.exists) return { ready: false, reason: \"STATE_MISSING\" };\n    const m02 = m02Snap.data(), m10 = m10Snap.data();\n    const status = clean(m10.status).toUpperCase();\n    if (clean(m02.status).toUpperCase() !== \"COMPLETE\") return { ready: false, reason: \"FULL_CELL_PENDING\", status };\n    if ([\"AVAILABLE\", \"ACTIVE\", \"COMPLETE\", \"FAILED\", \"DISABLED\"].includes(status)) return { ready: true, status };\n    if (status !== \"LOCKED\") return { ready: false, reason: \"INCOMPATIBLE_STATE\", status };\n    const now = Timestamp.now();\n    tx.update(m10Ref, {\n      missionId: \"M10\", agencyId, status: \"AVAILABLE\", windowSeconds: 300,\n      requiredParticipants: 0, requiredPlayerIds: [], requiredAgentCodes: [],\n      presenceByPlayer: {}, presenceCodes: {}, progressValue: \"0/?\",\n      activatedAt: m10.activatedAt || now, startedAt: null,\n      startedGameElapsedMs: null, pointsAwarded: 0, updatedAt: now\n    });\n    return { ready: true, status: \"AVAILABLE\" };\n  });\n"],
      [2638,2658,"  // The roster, clock, assignment and private codes share one transaction.\n  // Concurrent activations re-read the winner instead of replacing its codes.\n  return db.runTransaction(async tx => {\n  const [sessionSnap, m11Snap, secretSnap, runtimeSnap, gateSnap, eventSnap] = await Promise.all([\n    tx.get(sessionRef), tx.get(m11Ref), tx.get(secretRef),\n    tx.get(db.collection(\"runtime\").doc(\"active\")),\n    tx.get(sessionRef.collection(\"agencyMissions\").doc(`M15-${agencyId}`)),\n    tx.get(sessionRef.collection(\"events\").doc(`FLASH_EXCHANGE_ACTIVATED__${agencyId}`))\n"],
      [2666,2666,"\n  const activationSession = sessionSnap.data();\n  if (activationSession.status !== \"RUNNING\") return { activated: false, reason: \"NOT_RUNNING\" };\n  if (registration.hasExplicitMode(activationSession) &&\n      (!runtimeSnap.exists || runtimeSnap.data().sessionId !== sessionId || runtimeSnap.data().status !== \"RUNNING\")) {\n    return { activated: false, reason: \"INACTIVE_SESSION\" };\n  }\n  if (!m11Snap.exists) return { activated: false, reason: \"STATE_MISSING\" };\n"],
      [2678,2680,"    currentStatus === \"ACTIVE\"\n"],
      [2688,2689,"    [\"COMPLETE\", \"FAILED\", \"DISABLED\"]\n"],
      [2697,2697,"  if (secretSnap.exists || eventSnap.exists) {\n    throw new HttpsError(\"failed-precondition\", \"Échange M11 déjà enregistré avec un état incompatible. Aucun code recréé.\");\n  }\n  if (registration.hasExplicitMode(activationSession) &&\n      (!gateSnap.exists || ![\"COMPLETE\", \"FAILED\"].includes(gateSnap.data().status))) {\n    return { activated: false, reason: \"M15_PENDING\" };\n  }\n  const [playersSnap, locationsSnap] = await Promise.all([\n    tx.get(sessionRef.collection(\"players\").where(\"agencyId\", \"==\", agencyId).limit(121)),\n    tx.get(db.collection(\"locations\"))\n  ]);\n  if (playersSnap.size > 120) throw new HttpsError(\"failed-precondition\", \"Effectif M11 hors capacité.\");\n\n"],
      [2699,2701,"      ...doc.data(),\n      id: doc.id\n"],
      [2742,2744,"      ...doc.data(),\n      id: doc.id\n"],
      [2890,2892,"  const batch = tx;\n"],
      [3023,3040,"  tx.set(sessionRef.collection(\"events\").doc(`FLASH_EXCHANGE_ACTIVATED__${agencyId}`), {\n    type: \"FLASH_EXCHANGE_ACTIVATED\", missionId: \"M11\", agencyId,\n    requiredParticipants: players.length, createdAt: now\n  });\n"],
      [3047,3047,"  });\n"],
      [3063,3267,"async function syncAgencyCollectiveChain(sessionId, agencyId) {\n  const sessionRef = db.collection(\"sessions\").doc(sessionId);\n  const ref = id => sessionRef.collection(\"agencyMissions\").doc(`${id}-${agencyId}`);\n  const terminal = status => [\"COMPLETE\", \"FAILED\"].includes(clean(status).toUpperCase());\n  const transition = await db.runTransaction(async tx => {\n    if (!await collectiveSessionInTransaction(tx, sessionRef)) return { ignored: true };\n    const [m10Snap, m15Snap] = await Promise.all([tx.get(ref(\"M10\")), tx.get(ref(\"M15\"))]);\n    if (!m10Snap.exists || !m15Snap.exists) return { ignored: true };\n    const m10 = m10Snap.data(), m15 = m15Snap.data();\n    if (terminal(m10.status) && m15.status === \"LOCKED\") {\n      const now = Timestamp.now();\n      tx.update(ref(\"M15\"), {\n        missionId: \"M15\", agencyId, status: \"AVAILABLE\",\n        durationMinutes: Number(MISSION.M15.durationMinutes || 7),\n        requiredScans: Number(MISSION.M15.requiredScans || 3),\n        progressValue: \"0/3\", startedAt: null, startedGameElapsedMs: null,\n        pointsAwarded: 0, activatedAt: now, updatedAt: now\n      });\n    }\n    return { activateFlash: terminal(m15.status) };\n  });\n  if (transition.ignored) return { ok: true, agencyId, ignored: true };\n  if (transition.activateFlash) await activateFlashTransmissionForAgency(sessionId, agencyId);\n  // Re-read both ends of the final gate. A late event must never overwrite a\n  // successful Checkmate committed after the first part of this function.\n  await db.runTransaction(async tx => {\n    if (!await collectiveSessionInTransaction(tx, sessionRef)) return;\n    const [m11Snap, m12Snap] = await Promise.all([tx.get(ref(\"M11\")), tx.get(ref(\"M12\"))]);\n    if (!m11Snap.exists || !m12Snap.exists) return;\n    const m11 = m11Snap.data(), m12 = m12Snap.data();\n    if (!terminal(m11.status) || ![\"LOCKED\", \"AVAILABLE\"].includes(m12.status)) return;\n    const now = Timestamp.now();\n    tx.update(ref(\"M12\"), {\n      missionId: \"M12\", agencyId, status: \"ACTIVE\",\n      progressValue: m12.progressValue || \"0/4\", startedAt: m12.startedAt || now,\n      pointsAwarded: Number(m12.pointsAwarded || 0), updatedAt: now\n    });\n  });\n  return { ok: true, agencyId };\n"],
      [9772,9772,"\n// Server-bound agency grant. Security Rules also verify live ownership.\nexports.prepareAgencyMissionAccess = onCall(require(\"./lib/agency-access\").createAgencyAccess({ db, Timestamp, HttpsError }));\n"]
    ]
  },
  "public/app.js": {
    "before":"cf6cdf3595cbe31a24e8314ceef19dbaf2e5250fca40be30d264174f7e3847cc",
    "after":"1ab4d3ba2d23d6ab8db81e412c57a195f4b01cbadf01bf9ff8c2c91be268379d",
    "edits":[[4151,4159,"  const agencyAccess = SpyAgencyAccess.connect({\n    call,\n    getContext: () => ({ uid: terminalClosed || superseded ? null : auth.currentUser?.uid,\n      sessionId: currentPlayerSessionId, playerId: currentPlayerId, agencyId: currentPlayer?.agencyId }),\n    subscribe: agencyId => watch(sessionRef.collection(\"agencyMissions\").where(\"agencyId\", \"==\", agencyId), snap => {\n      currentAgencyMissions = {};\n      snap.forEach(doc => { const row = doc.data(); currentAgencyMissions[row.missionId] = row; });\n      renderMissionBoard();\n    }),\n    onError: message => missionMessage(message, \"error\")\n  });\n  playerUnsubs.push(() => agencyAccess.dispose());\n"]]
  },
  "public/index.html": {
    "before":"18689a78281aa341910a4b5d079089ac4a26dfdb7db90592c823c602c08c7c0e",
    "after":"8882799802707d2103ce4c1d659f6904415eeb4c1f7b5e52df06259a65ed8cdc",
    "edits":[[36,36,"  <script src=\"/agency-access.js\"></script>\n"]]
  },
  "firestore.rules": {
    "before":"8649ada33cdf3f67b3ee8cc88b49d2414050e5f4ce05c64ad9993f94e0bc60ff",
    "after":"c6d0a799364bede69c8413561be2586d29c54f0e27f795955463ecbba886196c",
    "edits":[
      [22,22,"    }\n\n    function agencyMember(sessionId, agencyId) {\n      let access = get(/databases/$(database)/documents/sessions/$(sessionId)/agencyAccess/$(request.auth.uid)).data;\n      let player = get(/databases/$(database)/documents/sessions/$(sessionId)/players/$(access.playerId)).data;\n      let session = get(/databases/$(database)/documents/sessions/$(sessionId)).data;\n      return access.version == 1 && access.agencyId == agencyId\n        && player.uid == request.auth.uid && player.agencyId == agencyId\n        && (!(\"participationMode\" in session)\n            || (session.participationMode == \"EXPLICIT_V1\"\n                && session.participationSchemaVersion == 1\n                && player.participation.status == \"ACTIVE\"));\n"],
      [96,97,"        allow read: if organizer() || (signedIn() && agencyMember(sessionId, resource.data.agencyId));\n"]
    ]
  },
  "tests/runtime.test.mjs": {
    "before":"cf9615484b760989be63aedfdb7c356d79b8db7ff5205f729c078219792ae671",
    "after":"a059f04c73dbcb6bbb4c2242798cb8ed1908d9f3909368266b6719532ae7a646",
    "edits":[
      [1,1,"import { registerCollectiveSafetyCases } from './collective-safety-cases.mjs';\n"],
      [112,113,"      if(['./lib/agency-access','./lib/registration','./lib/terminal-recovery','./lib/full-cell','./lib/departures','./lib/flash-departures','./lib/contact-departures','./lib/intel-availability','./lib/scan-routing','./lib/location-proof','./lib/location-qr-provisioning','./lib/session-creation','./lib/dead-drop-award','./lib/numbers-station-award','./lib/safe-route-award','./lib/course-express-award','./lib/intel-mission-awards','./lib/contact-mission-awards','./lib/infiltration-award','./lib/checkmate-letters','./lib/collected-info','./lib/course-express-destinations'].includes(name))return requireBackend(name);\n"],
      [121,122,"  const h=vm.runInContext('({MISSION,PERSONAL_MISSION_IDS,AGENCY_MISSION_IDS,normalizeToken,canonicalAgentCode,agentCodeAliases,normalizeAnswer,normalizeFinalTime,distributionFor,normalizePlayerMissions,withMissionCompletion,withPersonalMissionExit,personalSequenceIdsForPlayer,gameElapsedMs,publicMissionMeta,buildBalancedMissionRoutes08_,syncFullCellForAgency,syncRendezvousGate09,syncAgencyCollectiveChain,processFlashScan,activateFlashTransmissionForAgency,requireAuth,requireOrganizer,findSessionPlayerByCode,completePersonalMission,syncFlashDepartureDependencies,syncContactDepartureDependencies,syncIntelAvailability})',context);\n"],
      [234,234,"\nregisterCollectiveSafetyCases({ test, assert, load, plain });\n"]
    ]
  },
  "tests/emulator/privacy.test.mjs": {
    "before":"6b5eba14c3c24e038d96b5b277c75c9a83eac4571a444f1b9d49e7ed168b5631",
    "after":"8278940fc0aa0860e9b3ba4f66ef229b1febee79766ddc2773a1355256a5c0a1",
    "edits":[
      [25,26,"      [base]: { participationMode: 'EXPLICIT_V1', participationSchemaVersion: 1, status: 'RUNNING', checkmateLetters: { version: 1, completionPolicy: 'TREATED' } },\n"],
      [36,37,"      [base + '/checkmateAwards/SIS']: { version: 1, points: 300 },\n      [base + '/agencyMissions/M11-CIA']: { agencyId: 'CIA', status: 'ACTIVE', assignments: { c: { locationId: 'D01' } } },\n      [base + '/agencyAccess/alice']: { version: 1, playerId: 'a', agencyId: 'SIS' },\n      [base + '/agencyAccess/bob']: { version: 1, playerId: 'b', agencyId: 'SIS' },\n      [base + '/agencyAccess/carol']: { version: 1, playerId: 'c', agencyId: 'CIA' }\n"],
      [88,88,"\ntest('Rules: an agent reads only their own agency missions, both direct documents and filtered realtime-compatible queries', async () => {\n  const db = client('alice');\n  await assertSucceeds(getDoc(doc(db, base + '/agencyMissions/M12-SIS')));\n  const own = await assertSucceeds(getDocs(query(collection(db, base + '/agencyMissions'), where('agencyId', '==', 'SIS'))));\n  assert.equal(own.size, 1);\n  await assertFails(getDoc(doc(db, base + '/agencyMissions/M11-CIA')));\n  await assertFails(getDocs(query(collection(db, base + '/agencyMissions'), where('agencyId', '==', 'CIA'))));\n  await assertFails(getDocs(collection(db, base + '/agencyMissions')));\n  await assertFails(getDoc(doc(client('unregistered'), base + '/agencyMissions/M12-SIS')));\n  assert.equal((await assertSucceeds(getDocs(collection(client('org', { organizer: true }), base + '/agencyMissions')))).size, 2);\n});\ntest('Rules: clients cannot read or forge access grants, including organizer clients', async () => {\n  for (const db of [client('alice'), client('org', { organizer: true })]) {\n    await assertFails(getDoc(doc(db, base + '/agencyAccess/alice')));\n    await assertFails(setDoc(doc(db, base + '/agencyAccess/alice'), { version: 1, playerId: 'c', agencyId: 'CIA' }));\n  }\n});\ntest('Rules: an old grant stops working immediately when its card departs or changes owner', async () => {\n  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), base + '/players/a'), { 'participation.status': 'LEFT' }));\n  await assertFails(getDoc(doc(client('alice'), base + '/agencyMissions/M12-SIS')));\n  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), base + '/players/a'), { 'participation.status': 'ACTIVE', uid: 'replacement' }));\n  await assertFails(getDoc(doc(client('alice'), base + '/agencyMissions/M12-SIS')));\n  await assertFails(getDoc(doc(client('replacement'), base + '/agencyMissions/M12-SIS')));\n  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), base + '/agencyAccess/replacement'), { version: 1, playerId: 'a', agencyId: 'SIS' }));\n  await assertSucceeds(getDoc(doc(client('replacement'), base + '/agencyMissions/M12-SIS')));\n});\ntest('Rules: session boundaries and a forged grant-to-agency mismatch do not authorize opposing missions', async () => {\n  await env.withSecurityRulesDisabled(async c => {\n    await setDoc(doc(c.firestore(), base + '/agencyAccess/alice'), { version: 1, playerId: 'a', agencyId: 'CIA' });\n    await setDoc(doc(c.firestore(), 'sessions/other'), { status: 'RUNNING' });\n    await setDoc(doc(c.firestore(), 'sessions/other/agencyMissions/M11-SIS'), { agencyId: 'SIS', status: 'ACTIVE' });\n  });\n  await assertFails(getDoc(doc(client('alice'), base + '/agencyMissions/M11-CIA')));\n  await assertFails(getDoc(doc(client('alice'), 'sessions/other/agencyMissions/M11-SIS')));\n});\n"]
    ]
  }
}
''')
prepared = {}
for filename, patch in PATCHES.items():
    p = Path(filename)
    before = p.read_text()
    if hashlib.sha256(before.encode()).hexdigest() != patch['before']:
        raise RuntimeError(f'{filename}: source changed; inspect instead of overwriting')
    lines = before.splitlines(keepends=True)
    for start, end, text in reversed(patch['edits']):
        lines[start:end] = [text]
    after = ''.join(lines)
    if hashlib.sha256(after.encode()).hexdigest() != patch['after']:
        raise RuntimeError(f'{filename}: reconstructed source does not match review')
    prepared[p] = after
for path, content in prepared.items():
    path.write_text(content)
print('Applied exact reviewed transaction, realtime-access and test wiring.')
