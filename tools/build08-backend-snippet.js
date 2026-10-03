
// === BUILD 0.8 RANDOM ROUTES BEGIN ===
const RANDOM_ROUTE_BUILD_08 = "0.8";
const RANDOM_ROUTE_POOL_08 = Object.freeze([
  "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M13", "M14", "M15"
]);
const RANDOM_ROUTE_FIXED_FIRST_08 = "M01";
const RANDOM_ROUTE_FIXED_LAST_08 = "M12";
const RANDOM_ROUTE_COLLECTIVE_08 = Object.freeze(["M02", "M10", "M11", "M12"]);

function normalizeMission08_(value) {
  return String(value || "").trim().toUpperCase();
}

function clampRandomMissionCount08_(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 6;
  return Math.max(0, Math.min(RANDOM_ROUTE_POOL_08.length, Math.floor(parsed)));
}

function hashString08_(value) {
  const text = String(value || "");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry3208_(seed) {
  let a = seed >>> 0;
  return function random08() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle08_(values, random) {
  const result = values.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Répartition pseudo-aléatoire équilibrée : à chaque choix, la mission la moins
 * distribuée jusque-là est prioritaire. Les égalités sont départagées par un
 * générateur déterministe lié à la session et au joueur.
 */
function buildBalancedMissionRoutes08_(players, requestedCount, sessionId) {
  const randomMissionCount = clampRandomMissionCount08_(requestedCount);
  const usage = Object.fromEntries(RANDOM_ROUTE_POOL_08.map(id => [id, 0]));

  const orderedPlayers = players
    .slice()
    .sort((a, b) => {
      const ak = `${String(a.agencyId || "")}:${String(a.agentCode || a.id || "")}`;
      const bk = `${String(b.agencyId || "")}:${String(b.agentCode || b.id || "")}`;
      return ak.localeCompare(bk, undefined, { numeric: true });
    });

  const routes = orderedPlayers.map((player, playerIndex) => {
    const identity = String(player.agentCode || player.id || playerIndex);
    const random = mulberry3208_(hashString08_(`${sessionId}|${identity}|route08`));
    const selected = [];

    for (let slot = 0; slot < randomMissionCount; slot += 1) {
      const eligible = RANDOM_ROUTE_POOL_08.filter(id => !selected.includes(id));
      const minUsage = Math.min(...eligible.map(id => usage[id]));
      const leastUsed = eligible.filter(id => usage[id] === minUsage);
      const pick = leastUsed[Math.floor(random() * leastUsed.length)];
      selected.push(pick);
      usage[pick] += 1;
    }

    const randomOrder = shuffle08_(selected, random);
    return {
      id: player.id,
      ref: player.ref,
      agentCode: player.agentCode || player.id,
      agencyId: player.agencyId || "",
      randomMissionIds: randomOrder,
      missionRoute: [RANDOM_ROUTE_FIXED_FIRST_08, ...randomOrder, RANDOM_ROUTE_FIXED_LAST_08]
    };
  });

  return { routes, usage, randomMissionCount };
}

function tokenCandidates08_(playerId, data) {
  return [
    playerId,
    data && data.token,
    data && data.agentToken,
    data && data.agent_token,
    data && data.qrToken,
    data && data.qr_token
  ]
    .filter(Boolean)
    .map(value => normalizeToken(value));
}

function uidCandidates08_(data) {
  return [
    data && data.claimedByUid,
    data && data.claimedUid,
    data && data.ownerUid,
    data && data.userUid,
    data && data.uid,
    data && data.claimedBy,
    data && data.authUid
  ]
    .filter(Boolean)
    .map(value => String(value));
}

async function activeSession08_() {
  const runtimeSnap = await db.collection("runtime").doc("active").get();
  if (!runtimeSnap.exists || !runtimeSnap.data().sessionId) {
    throw new HttpsError("failed-precondition", "Aucune partie active.");
  }
  const runtime = runtimeSnap.data();
  return {
    runtime,
    sessionId: runtime.sessionId,
    sessionRef: db.collection("sessions").doc(runtime.sessionId)
  };
}

async function resolveActivePlayer08_(request, token) {
  const active = await activeSession08_();
  const playersSnap = await active.sessionRef.collection("players").get();
  const wantedToken = token ? normalizeToken(token) : "";
  const wantedUid = request && request.auth && request.auth.uid ? String(request.auth.uid) : "";

  let matched = null;
  playersSnap.forEach(doc => {
    if (matched) return;
    const data = doc.data() || {};
    const tokenMatch = wantedToken && tokenCandidates08_(doc.id, data).includes(wantedToken);
    const uidMatch = wantedUid && uidCandidates08_(data).includes(wantedUid);
    if (tokenMatch || uidMatch) {
      matched = { id: doc.id, ref: doc.ref, data };
    }
  });

  return { ...active, player: matched };
}

async function assertMissionRoute08_(request, token, missionId) {
  const normalizedMission = normalizeMission08_(missionId);
  if (!normalizedMission) return;

  if (
    RANDOM_ROUTE_COLLECTIVE_08.includes(normalizedMission) ||
    normalizedMission === RANDOM_ROUTE_FIXED_FIRST_08 ||
    normalizedMission === RANDOM_ROUTE_FIXED_LAST_08
  ) {
    return;
  }

  const resolved = await resolveActivePlayer08_(request, token);
  if (!resolved.player) return; // compatibilité avec les anciennes sessions / anciens claims

  const route = Array.isArray(resolved.player.data.missionRoute08)
    ? resolved.player.data.missionRoute08.map(normalizeMission08_)
    : null;

  if (!route || route.length === 0) return;

  if (!route.includes(normalizedMission)) {
    throw new HttpsError(
      "failed-precondition",
      `La mission ${normalizedMission} ne fait pas partie de votre parcours de cette partie.`
    );
  }
}

exports.assignRandomMissionRoutes08 = onCall(async request => {
  requireOrganizer(request);

  const active = await activeSession08_();
  const playersSnap = await active.sessionRef.collection("players").get();

  if (playersSnap.empty) {
    throw new HttpsError("failed-precondition", "Aucun joueur n'est préparé dans cette session.");
  }

  const players = playersSnap.docs.map(doc => {
    const data = doc.data() || {};
    return {
      id: doc.id,
      ref: doc.ref,
      agentCode: data.agentCode || data.agent_code || doc.id,
      agencyId: data.agencyId || data.agency_id || ""
    };
  });

  const plan = buildBalancedMissionRoutes08_(
    players,
    request.data && request.data.randomMissionCount,
    active.sessionId
  );

  const batch = db.batch();
  plan.routes.forEach(route => {
    batch.set(route.ref, {
      routeVersion: RANDOM_ROUTE_BUILD_08,
      randomMissionCount08: plan.randomMissionCount,
      randomMissionIds08: route.randomMissionIds,
      missionRoute08: route.missionRoute,
      routeAssignedAt08: FieldValue.serverTimestamp()
    }, { merge: true });
  });

  const routeSettings = {
    routeVersion: RANDOM_ROUTE_BUILD_08,
    randomMissionCount08: plan.randomMissionCount,
    randomMissionPool08: RANDOM_ROUTE_POOL_08.slice(),
    fixedFirstMission08: RANDOM_ROUTE_FIXED_FIRST_08,
    fixedLastMission08: RANDOM_ROUTE_FIXED_LAST_08,
    collectiveMissionIds08: RANDOM_ROUTE_COLLECTIVE_08.slice(),
    missionDistribution08: plan.usage,
    routesAssignedAt08: FieldValue.serverTimestamp()
  };

  batch.set(active.sessionRef, routeSettings, { merge: true });
  batch.set(db.collection("runtime").doc("active"), routeSettings, { merge: true });
  await batch.commit();

  return {
    ok: true,
    build: RANDOM_ROUTE_BUILD_08,
    sessionId: active.sessionId,
    playerCount: plan.routes.length,
    randomMissionCount: plan.randomMissionCount,
    missionCounts: plan.usage,
    routes: plan.routes.map(route => ({
      agentCode: route.agentCode,
      agencyId: route.agencyId,
      randomMissionIds: route.randomMissionIds,
      missionRoute: route.missionRoute
    }))
  };
});

exports.getMyMissionRoute08 = onCall(async request => {
  requireAuth(request);
  const token = normalizeToken(request.data && request.data.token);
  const resolved = await resolveActivePlayer08_(request, token);

  if (!resolved.player) {
    throw new HttpsError("not-found", "Impossible de retrouver votre parcours dans la partie active.");
  }

  const data = resolved.player.data || {};
  const route = Array.isArray(data.missionRoute08) ? data.missionRoute08 : [];

  return {
    ok: true,
    build: RANDOM_ROUTE_BUILD_08,
    sessionId: resolved.sessionId,
    agentCode: data.agentCode || data.agent_code || resolved.player.id,
    randomMissionCount: Number(data.randomMissionCount08 || 0),
    randomMissionIds: Array.isArray(data.randomMissionIds08) ? data.randomMissionIds08 : [],
    route
  };
});
// === BUILD 0.8 RANDOM ROUTES END ===
