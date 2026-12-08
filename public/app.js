"use strict";

const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];
const COLORS = {
  SIS: "#E2C46D",
  CIA: "#7FC6F2",
  KGB: "#F07872",
  SDECE: "#A8C993"
};

const APP_META = {
  productName: "Spy Party",
  era: "1964",
  gameLogoUrl: "",
  homeBackgroundUrl: "",
  defaultMissionImageUrl: ""
};

function applyAppConfig(config) {
  if (!config || typeof config !== "object") return;
  APP_META.productName = config.productName || APP_META.productName;
  APP_META.era = config.era || APP_META.era;
  APP_META.gameLogoUrl = config.gameLogoUrl || APP_META.gameLogoUrl;
  APP_META.homeBackgroundUrl = config.homeBackgroundUrl || APP_META.homeBackgroundUrl;
  APP_META.defaultMissionImageUrl = config.defaultMissionImageUrl || APP_META.defaultMissionImageUrl;
  document.title = APP_META.productName;
  const brand = document.getElementById("playerBrand");
  if (brand) brand.textContent = `${APP_META.productName.toUpperCase()} // ${APP_META.era}`;
}

const MISSION_META = {
  M01: { name: "Family Reunion", scope: "PERSONAL", type: "CONTACT_SAME_AGENCY", points: 30, pointsAgency: 0, icon: "⌁", sequenceOrder: 1, instruction: "Retrouvez 2 agents de votre agence. Utilisez votre protocole de reconnaissance, puis authentifiez chaque rencontre." },
  M02: { name: "Full Cell", scope: "AGENCY", type: "AUTO_AGENCY", points: 100, icon: "◎", instruction: "Tous les membres de votre agence doivent terminer Family Reunion. La validation est automatique." },
  M03: { name: "Dead Drop", scope: "PERSONAL", type: "VISIT", points: 20, pointsAgency: 0, icon: "⌖", sequenceOrder: 2, instruction: "Trouvez Dead Drop Alpha et scannez son QR code.", prerequisite: "M01" },
  M13: { name: "Course Express", scope: "PERSONAL", type: "QR_RACE", points: 40, pointsAgency: 0, icon: "⚡", sequenceOrder: 3, durationMinutes: 5, requiredScans: 2, instruction: "Le réseau bouge. Trouvez et scannez 2 points de terrain différents avant la fin du compte à rebours.", prerequisite: "M03" },
  M04: { name: "Eyes Only", scope: "PERSONAL", type: "VISIT_ANSWER", points: 30, pointsAgency: 0, icon: "◈", sequenceOrder: 4, instruction: "Trouvez le Poste d'écoute et scannez son QR. La transmission interceptée vous indiquera où récupérer le mot de passe.", prerequisite: "M13" },
  M07: { name: "Foreign Contact", scope: "PERSONAL", type: "CONTACT_OTHER_AGENCY", points: 40, pointsAgency: 0, icon: "◎", sequenceOrder: 5, instruction: "Rencontrez un agent d'une autre agence et faites authentifier la rencontre.", prerequisite: "M04" },
  M14: { name: "Infiltration", scope: "PERSONAL", type: "INFILTRATION", points: 30, pointsAgency: 80, icon: "◉", sequenceOrder: 6, rewardMode: "APPROACH_PHRASE", instruction: "Infiltrez une agence adverse : bluffez un agent étranger et scannez discrètement sa carte. Une identité déjà compromise par votre agence ne peut pas être exploitée deux fois.", prerequisite: "M07" },
  M05: { name: "Safe Route", scope: "PERSONAL", type: "SEQUENCE", points: 50, pointsAgency: 0, icon: "→", sequenceOrder: 7, instruction: "Suivez les relais dans l'ordre indiqué par le terminal : Central téléphonique → Archives → Valise diplomatique.", prerequisite: "M14" },
  M15: {
    name: "Triangulation",
    scope: "AGENCY",
    type: "AGENCY_TRIANGULATION",
    points: 70,
    pointsAgency: 70,
    icon: "△",
    durationMinutes: 7,
    requiredScans: 3,
    requiredParticipants: 3,
    instruction: "Trois agents distincts de votre agence doivent scanner trois points de terrain différents. Le premier scan déclenche le chrono collectif de 7 minutes.",
    prerequisite: "M10"
  },
  M06: { name: "Numbers Station", scope: "PERSONAL", type: "VISIT_ANSWER", points: 50, pointsAgency: 0, icon: "◷", sequenceOrder: 9, instruction: "Trouvez la Radio clandestine, scannez son QR et décodez la transmission.", prerequisite: "M05" },
  M08: { name: "The Courier", scope: "PERSONAL", type: "INTEL_SUBMIT", points: 70, pointsAgency: 0, icon: "◆", sequenceOrder: 10, instruction: "Retrouvez le mot de passe du courrier qui vous a été assigné. Ce renseignement est détenu par plusieurs agents présents : négociez, échangez ou bluffez pour l'obtenir.", prerequisite: "M06" },
  M09: { name: "Loose Lips", scope: "PERSONAL", type: "INTEL_SUBMIT", points: 80, pointsAgency: 0, icon: "◆", sequenceOrder: 11, instruction: "Découvrez le nom de code de l'opération secrète qui vous a été assignée. Ce renseignement circule parmi plusieurs agents présents.", prerequisite: "M08" },
  M10: { name: "Rendezvous", scope: "AGENCY", type: "GROUP_VISIT", points: 120, icon: "◉", instruction: "3 agents de votre agence doivent scanner Dead Drop Alpha dans une fenêtre de 2 minutes.", prerequisite: "M02" },
  M11: {
    name: "Flash Transmission",
    scope: "AGENCY",
    type: "DISTRIBUTED_CODE_EXCHANGE",
    points: 100,
    icon: "◷",
    durationMinutes: 15,
    prerequisite: "M15",
    instruction: "Rejoignez votre poste, scannez son QR et interceptez un code destiné à un autre agent. Retrouvez ensuite le collègue qui détient votre propre code."
  },
  M12: { name: "Operation Checkmate", scope: "AGENCY", type: "FINAL_SUBMISSION", points: 300, icon: "♜", instruction: "Reconstituez le dossier final de l'opération : identité de la cible, ville de l'opération, heure du rendez-vous et mot de passe du courrier.", prerequisite: "M11" }
};

const PERSONAL_IDS = ["M01", "M03", "M13", "M04", "M07", "M14", "M05", "M06", "M08", "M09"];
const AGENCY_IDS = ["M02", "M10", "M15", "M11", "M12"];

const app = document.getElementById("app");

let locationQrEntry = SpyLocationQr.takeEntry();
const qs = new URLSearchParams(location.search);
const organizerMode = qs.get("organizer") === "1" || qs.get("org") === "1";
const tokenFromUrl = qs.get("t");
const locationFromUrl = qs.get("loc");
const initialTab = qs.get("tab") || "";

// AUTH SÉPARÉE :
// - joueurs = application Firebase par défaut
// - organisateur = application Firebase nommée indépendante
//
// Ainsi un joueur qui passe en authentification anonyme
// ne peut plus déconnecter le dashboard organisateur.
const firebaseApp = organizerMode
  ? (
      firebase.apps.find(a => a.name === "spyPartyOrganizer") ||
      firebase.initializeApp(
        firebase.app().options,
        "spyPartyOrganizer"
      )
    )
  : firebase.app();

const auth = firebaseApp.auth();
const db = firebaseApp.firestore();
const fx = firebaseApp.functions();

const call = name => fx.httpsCallable(name);

function displayAgentCode(agencyId, value) {
  const raw = String(value == null ? "" : value).trim().toUpperCase();
  const agency = String(agencyId || "").trim().toUpperCase();
  if (agency === "SIS") {
    const match = raw.match(/^0*(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      return n <= 9
        ? String(n).padStart(3, "0")
        : "00" + String(n);
    }
  }
  if (agency === "CIA") {
    const match = raw.match(/^C0*(\d+)$/);
    if (match) return `C${String(Number(match[1])).padStart(2, "0")}`;
  }
  if (agency === "KGB") {
    const match = raw.match(/^K0*(\d+)$/);
    if (match) return `K${String(Number(match[1])).padStart(2, "0")}`;
  }
  if (agency === "SDECE") {
    const match = raw.match(/^OSS0*(\d+)$/);
    if (match) return `OSS${String(Number(match[1]))}`;
  }
  return raw;
}

function applyMissionMeta(meta) {
  if (!meta || typeof meta !== "object") return;
  Object.entries(meta).forEach(([id, row]) => {
    if (!MISSION_META[id] || !row) return;
    const current = MISSION_META[id];
    MISSION_META[id] = {
      ...current,
      ...row,
      name: row.name || current.name,
      instruction: row.instruction || current.instruction,
      icon: row.icon || current.icon,
      prerequisite: Array.isArray(row.prerequisite)
        ? row.prerequisite
        : (row.prerequisite || current.prerequisite || ""),
      points: Number(row.points ?? current.points ?? 0)
    };
  });
}

let activeAgentToken = "";
let currentPlayer = null;
let collectedInfoPlayer = null;
let currentSession = null;
let currentPlayerSessionId = "";
let currentPlayerId = "";
let organizerSettings = null;
let currentAgencyMissions = {};
let currentScores = {};
let currentNotifications = [];
let notificationSnapshotInitialized = false;
let missionFeedback = null;
let playerUnsubs = [];
let serverClockOffsetMs = 0, lastHeartbeatMs = 0, finalV3Session = "", finalV3Rows = null;
let organizerUnsubs = [];
let playerTimer = null;
let organizerTimer = null;
let booting = false;
let lastRenderedPersonalMissionId = "";
let triangulationExpiryRequested = false;
let flashExpiryRequested = false;
let rendezvousExpiryRequested = false;
let personalExpiryRequestedFor = "";
let qrScannerStream = null;
let qrScannerLoop = null;

function esc(value) {
  return String(value == null ? "" : value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function setAccent(color) {
  document.documentElement.style.setProperty("--accent", color || COLORS.SIS);
}

function setPageBackground(url) {
  const value = String(url || "").trim();
  document.body.classList.toggle("visual-bg", Boolean(value));
  document.body.style.backgroundImage = value
    ? `linear-gradient(rgba(6,10,16,.58), rgba(6,10,16,.86)), url("${value.replaceAll('"', '%22')}")`
    : "";
  document.body.style.backgroundSize = value ? "cover" : "";
  document.body.style.backgroundPosition = value ? "center" : "";
  document.body.style.backgroundAttachment = value ? "fixed" : "";
}

function applyPlayerVisuals(player = currentPlayer) {
  if (!player) return;
  setAccent(player.agencyColor || COLORS[player.agencyId]);
  setPageBackground(player.agencyBackgroundUrl || APP_META.homeBackgroundUrl || "");
}

function errorText(error) {
  let text = error && error.message ? error.message : "Une erreur est survenue.";
  return text
    .replace(/^FirebaseError:\s*/i, "")
    .replace(/^functions\//i, "");
}

function renderLoading(text = "Initialisation du terminal…") {
  app.innerHTML = `
    <section class="loading">
      <div class="eyebrow">SPY PARTY // 1964</div>
      <h1>${esc(text)}</h1>
    </section>
  `;
}

function stopPlayerListeners() {
  finalV3Session="";finalV3Rows=null;
  if (typeof collectedInfoPlayer !== "undefined") { collectedInfoPlayer?.dispose(); collectedInfoPlayer = null; }
  playerUnsubs.forEach(fn => {
    try { fn(); } catch (_) {}
  });
  playerUnsubs = [];
  if (playerTimer) clearInterval(playerTimer);
  playerTimer = null;
}

function stopOrganizerListeners() {
  organizerUnsubs.forEach(fn => {
    try { fn(); } catch (_) {}
  });
  organizerUnsubs = [];
  currentOrgSessionUnsubs.forEach(fn => {
    try { fn(); } catch (_) {}
  });
  currentOrgSessionUnsubs = [];
  currentOrgSessionId = null;
  if (organizerTimer) clearInterval(organizerTimer);
  organizerTimer = null;
}

async function signInPlayer() {
  if (auth.currentUser && !auth.currentUser.isAnonymous) {
    await auth.signOut();
  }
  if (!auth.currentUser) {
    await auth.signInAnonymously();
  }
}

function statusLabel(status) {
  return ({
    READY: "PRÊTE",
    RUNNING: "EN COURS",
    PAUSED: "EN PAUSE",
    FINISHED: "TERMINÉE",
    LOCKED: "VERROUILLÉE",
    AVAILABLE: "DISPONIBLE",
    ACTIVE: "EN COURS",
    COMPLETE: "ACCOMPLIE",
    QUEUED: "À VENIR",
    ABANDONED: "ABANDONNÉE",
    FAILED: "ÉCHOUÉE",
    DISABLED: "INACTIVE"
  })[status] || status || "INCONNU";
}

function statusClass(status) {
  if (status === "COMPLETE" || status === "RUNNING") return "live";
  if (status === "PAUSED") return "paused";
  if (status === "FINISHED" || status === "FAILED") return "finished";
  if (status === "AVAILABLE" || status === "QUEUED") return "available";
  if (status === "ABANDONED") return "abandoned";
  return "";
}

function timestampMs(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value.seconds != null) return Number(value.seconds) * 1000;
  return 0;
}

function elapsedMs(session) {
  if (!session || !session.startedAt) return 0;
  const started = timestampMs(session.startedAt);
  let end = Date.now() + (typeof serverClockOffsetMs === "number" ? serverClockOffsetMs : 0);
  if (session.status === "PAUSED") end = timestampMs(session.pausedAt) || end;
  if (session.status === "FINISHED") end = timestampMs(session.endedAt) || end;
  return Math.max(0, end - started - Number(session.totalPausedMs || 0));
}

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function distributionHtml(distribution = {}) {
  return `
    <div class="distribution">
      ${AGENCIES.map(id => `
        <div class="agency-box" style="--agency:${COLORS[id]}">
          <strong>${id}</strong>
          <span>${Number(distribution[id] || 0)} agents</span>
        </div>
      `).join("")}
    </div>
  `;
}

function scoresHtml(scores, ownAgency = "") {
  const list = AGENCIES.map(id => scores[id] || { agencyId: id, score: 0 });
  const max = Math.max(1, ...list.map(row => Number(row.score || 0)));

  return `
    <div class="scores">
      ${list.map(row => {
        const id = row.agencyId;
        const total = Number(row.score || 0);
        const width = total > 0 ? Math.max(4, Math.round(total / max * 100)) : 0;
        return `
          <div class="score-row ${id === ownAgency ? "own-agency" : ""}">
            <div class="score-top">
              <div class="score-name" style="color:${COLORS[id]}">${id}</div>
              <div class="muted">${id === ownAgency ? "VOTRE AGENCE" : "RAPPORT DE FORCE"}</div>
              <div class="score-value">${total} PTS</div>
            </div>
            <div class="score-track">
              <div class="score-fill" style="width:${width}%;background:${COLORS[id]}"></div>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function playerTerminalUrl(token = activeAgentToken, tab = "") {
  const params = new URLSearchParams();
  params.set("t", token);
  if (tab) params.set("tab", tab);
  return `${location.origin}${location.pathname}?${params.toString()}`;
}

function missionStatusForPlayer(player, missionId) {
  const state = player && player.missions && player.missions[missionId];
  if (state && state.status) return String(state.status).toUpperCase();
  if (player && Array.isArray(player.completedMissionIds) && player.completedMissionIds.includes(missionId)) return "COMPLETE";
  if (player && Array.isArray(player.activeMissionIds) && player.activeMissionIds.includes(missionId)) return "ACTIVE";
  return missionId === "M01" ? "ACTIVE" : "QUEUED";
}

function personalSequence() {
  return PERSONAL_IDS
    .filter(id => MISSION_META[id] && MISSION_META[id].enabled !== false)
    .slice()
    .sort((a, b) => {
      const ao = Number(MISSION_META[a].sequenceOrder || 999);
      const bo = Number(MISSION_META[b].sequenceOrder || 999);
      return ao - bo || PERSONAL_IDS.indexOf(a) - PERSONAL_IDS.indexOf(b);
    });
}

function activePersonalMissionId() {
  if (!currentPlayer) return "";
  return personalSequence().find(id => missionStatusForPlayer(currentPlayer, id) === "ACTIVE") || "";
}

function personalMissionStats() {
  const sequence = personalSequence();
  let complete = 0;
  let abandoned = 0;
  let failed = 0;
  sequence.forEach(id => {
    const status = missionStatusForPlayer(currentPlayer, id);
    if (status === "COMPLETE") complete += 1;
    if (status === "ABANDONED") abandoned += 1;
    if (status === "FAILED") failed += 1;
  });
  return {
    total: sequence.length,
    complete,
    abandoned,
    failed,
    treated: complete + abandoned + failed
  };
}

function agencyMissionState(missionId) {
  return currentAgencyMissions[missionId] || {};
}

function flashRemainingMsClient(state = agencyMissionState("M11")) {
  if (!currentSession || !state || String(state.status || "").toUpperCase() !== "ACTIVE") return 0;
  const durationMs = Math.max(1, Number(state.durationMinutes || MISSION_META.M11.durationMinutes || 15)) * 60 * 1000;
  const startedGameElapsedMs = Number(state.startedGameElapsedMs || 0);
  return Math.max(0, durationMs - Math.max(0, elapsedMs(currentSession) - startedGameElapsedMs));
}

function triangulationRemainingMsClient(
  state = agencyMissionState("M15")
) {
  const status =
    String(state && state.status || "")
      .toUpperCase();

  if (
    !currentSession ||
    !state ||
    !["ACTIVE", "AVAILABLE"].includes(status)
  ) {
    return null;
  }

  if (
    state.startedGameElapsedMs === undefined ||
    state.startedGameElapsedMs === null
  ) {
    return null;
  }

  const durationMs =
    Math.max(
      1,
      Number(
        state.durationMinutes ||
        MISSION_META.M15.durationMinutes ||
        7
      )
    ) * 60 * 1000;

  return Math.max(
    0,
    durationMs -
      Math.max(
        0,
        elapsedMs(currentSession) -
        Number(state.startedGameElapsedMs || 0)
      )
  );
}

function personalTimedRemainingMsClient(missionId, state) {
  const meta = MISSION_META[missionId] || {};
  if (!currentSession || !state || meta.type !== "QR_RACE" || String(state.status || "").toUpperCase() !== "ACTIVE") return 0;
  const durationMs = Math.max(1, Number(state.durationMinutes || meta.durationMinutes || 5)) * 60 * 1000;
  if (state.startedGameElapsedMs === undefined || state.startedGameElapsedMs === null) return durationMs;
  return Math.max(0, durationMs - Math.max(0, elapsedMs(currentSession) - Number(state.startedGameElapsedMs || 0)));
}

function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function missionProgressText(missionId, state) {
  if (!state) return "";
  if (state.progressValue) return state.progressValue;
  if (missionId === "M01") {
    const contacts = Array.isArray(state.contacts) ? state.contacts.length : 0;
    const required = Number(MISSION_META.M01.requiredContacts || 2);
    return `${contacts}/${required}`;
  }
  return "";
}

function scannerButton(label = "SCANNER UN QR", missionId = "") {
  return `<button class="button primary mission-action scan-action" data-action="scan-qr" data-mission="${esc(missionId)}">⌁ ${esc(label)}</button>`;
}

function abandonButton(missionId) {
  if (!missionId || missionId === "M01") return "";
  return `<button class="button ghost danger-text mission-action abandon-action" data-action="abandon" data-mission="${esc(missionId)}">ABANDONNER LA MISSION</button>`;
}

function personalMissionActionHtml(missionId, state) {
  if (missionId === "M01") {
    const adjustedGoal = Number(state?.effectiveRequiredContacts || state?.requiredContacts || MISSION_META.M01.requiredContacts || 2);
    const availability = state?.contactAvailability === "WAITING_FOR_COLLEAGUE"
      ? "Aucun collègue disponible pour le moment. Attendez une inscription ou contactez l'organisateur. Aucun contact fictif n'est validé."
      : `Objectif actuel : ${adjustedGoal} contact${adjustedGoal > 1 ? "s" : ""} réciproque${adjustedGoal > 1 ? "s" : ""}. Les contacts déjà confirmés restent acquis.`;
    return `
      <div class="notice compact mission-objective">${esc(availability)}</div>
      <div class="mission-form">
        <input class="input compact-input" id="familyTarget" placeholder="Code du collègue rencontré" autocomplete="off" autocapitalize="characters">
        <button class="button primary mission-action" data-action="family-contact">AUTHENTIFIER LE COLLÈGUE</button>
      </div>
      <p class="muted compact-text mission-help">Family Reunion reste obligatoire : elle permet de reformer votre cellule avant la suite des opérations.</p>
    `;
  }

  const meta = MISSION_META[missionId] || {};

  if (meta.type === "QR_RACE") {
    const remaining = personalTimedRemainingMsClient(missionId, state || {});
    const assigned = missionId === "M13" && (state?.destinationMode === "ASSIGNED_PAIR_V1" || currentSession?.courseExpressMode === "ASSIGNED_PAIR_V1");
    const required = assigned ? 2 : Math.max(1, Number(meta.requiredScans || 2));
    const count = Array.isArray(state && state.scannedLocations) ? state.scannedLocations.length : 0;
    return `
      <div class="flash-countdown-wrap personal-race-countdown-wrap">
        <div class="eyebrow">TEMPS RESTANT</div>
        <div class="flash-countdown personal-race-countdown" id="personalMissionCountdown">${formatCountdown(remaining)}</div>
      </div>
      <div class="notice compact mission-objective"><strong>${count}/${required}</strong> QR distinct${required > 1 ? "s" : ""} validé${count > 1 ? "s" : ""}</div>
      ${assigned ? SpyCourseDestinations.render(state) : ""}
      ${!assigned || SpyCourseDestinations.valid(state) ? scannerButton(assigned ? "SCANNER L’UN DE MES DEUX LIEUX" : "SCANNER UN QR DE TERRAIN", missionId) : ""}
      ${abandonButton(missionId)}
    `;
  }

  if (meta.type === "INFILTRATION") {
    return `
      <div class="notice compact mission-objective"><strong>OBJECTIF :</strong> obtenir discrètement le QR d'un agent d'une autre agence.</div>
      ${scannerButton("SCANNER UNE CARTE AGENT", missionId)}
      <p class="muted compact-text mission-help">La cible n'a rien à confirmer. Une réussite rapporte des points à votre agence et révèle un élément de son protocole.</p>
      ${abandonButton(missionId)}
    `;
  }

  if (missionId === "M03") {
    return `${scannerButton("SCANNER DEAD DROP ALPHA", missionId)}${abandonButton(missionId)}`;
  }

  if (missionId === "M04") {

    const telegramReady =
      Boolean(
        state &&
        (
          state.telegramReceivedAt ||
          state.eyesOnlyStage === "ANSWER" ||
          state.lastLocation === "D10"
        )
      );

    const postListenDone =
      Boolean(
        state &&
        (
          state.postListenScannedAt ||
          state.eyesOnlyStage ===
            "FIND_TELEGRAM_OFFICE" ||
          state.lastLocation === "D03"
        )
      );

    /*
     * ETAPE 3 : le télégramme est dans Notifications.
     */
    if (telegramReady) {

      return `
        <div class="notice compact mission-objective">
          <strong>TÉLÉGRAMME REÇU.</strong><br>
          Consultez le Dossier secret du Terminal,
          décryptez le message puis transmettez
          le mot de passe.
        </div>

        <div class="mission-form">

          <label class="eyebrow">
            MOT DE PASSE DÉCRYPTÉ
          </label>

          <input
            class="input compact-input"
            id="answer-M04"
            placeholder="MOT DE PASSE"
            autocomplete="off"
            autocapitalize="characters"
          >

          <button
            class="button primary mission-action"
            data-action="submit-answer"
            data-mission="M04"
          >
            TRANSMETTRE
          </button>

        </div>

        ${abandonButton(missionId)}
      `;
    }


    /*
     * ETAPE 2 : D03 a été trouvé.
     */
    if (postListenDone) {

      return `
        <div class="notice compact mission-objective">
          <strong>TRANSMISSION PARTIELLE INTERCEPTÉE.</strong><br>
          Le mot de passe a été acheminé au
          <strong>Bureau des télégrammes — D10</strong>.
        </div>

        ${scannerButton(
          "SCANNER LE BUREAU DES TÉLÉGRAMMES",
          missionId
        )}

        ${abandonButton(missionId)}
      `;
    }


    /*
     * ETAPE 1.
     */
    return `
      <div class="notice compact mission-objective">
        Retrouvez le
        <strong>Poste d'écoute — D03</strong>
        et scannez son QR.
      </div>

      ${scannerButton(
        "SCANNER LE POSTE D'ÉCOUTE",
        missionId
      )}

      ${abandonButton(missionId)}
    `;
  }

  if (missionId === "M05") {
    const index = Number(state && state.progressIndex || 0);
    const route = Array.isArray(MISSION_META.M05.route) && MISSION_META.M05.route.length
      ? MISSION_META.M05.route
      : ["D02", "D05", "D04"];
    const next = route[index] || "ROUTE TERMINÉE";
    return `
      <div class="notice compact mission-objective">PROCHAIN RELAIS · <strong>${esc(next)}</strong></div>
      ${scannerButton("SCANNER LE PROCHAIN RELAIS", missionId)}
      ${abandonButton(missionId)}
    `;
  }

  if (missionId === "M06") {
    if (state && state.lastLocation) {
      return `
        <div class="mission-form">
          <div class="transmission">${esc(meta.transmission || "2 · 5 · 18 · 12 · 9 · 14")}</div>
          <div class="decoder">1=A · 2=B · … · 26=Z</div>
          <label class="eyebrow">VILLE DÉCODÉE</label>
          <input class="input compact-input" id="answer-M06" placeholder="VILLE" autocomplete="off" autocapitalize="characters">
          <button class="button primary mission-action" data-action="submit-answer" data-mission="M06">TRANSMETTRE</button>
        </div>
        ${abandonButton(missionId)}
      `;
    }
    return `${scannerButton("SCANNER LA RADIO CLANDESTINE", missionId)}${abandonButton(missionId)}`;
  }

  if (missionId === "M07") {
    if (currentPlayer?.foreignContactAvailability === "WAITING_FOR_FOREIGN_AGENCY") {
      return `<div class="notice compact">Aucune agence étrangère n'est actuellement disponible. Attendez une inscription ou abandonnez cette mission sans points.</div>${abandonButton(missionId)}`;
    }
    const targetAgency =
      String(
        currentPlayer &&
        currentPlayer.foreignContactTargetAgencyId ||
        ""
      )
        .trim()
        .toUpperCase();

    return `
      <div class="notice compact mission-objective">
        <div class="eyebrow">AGENCE CIBLE</div>

        <strong>
          ${esc(targetAgency || "AGENCE ÉTRANGÈRE")}
        </strong>

        <p class="muted compact-text">
          ${
            targetAgency
              ? `Votre source est formelle : le contact appartient au ${esc(targetAgency)}. Identifiez l'un de ses agents et obtenez son matricule. Ne vous fiez pas aux apparences.`
              : `Identifiez un agent d'une autre agence et obtenez son matricule.`
          }
        </p>
      </div>

      <div class="mission-form">
        <input
          class="input compact-input"
          id="foreignTarget"
          placeholder="MATRICULE DE L'AGENT CIBLÉ"
          autocomplete="off"
          autocapitalize="characters"
        >

        <button
          class="button primary mission-action"
          data-action="foreign-request"
        >
          AUTHENTIFIER LE CONTACT
        </button>
      </div>

      ${abandonButton(missionId)}
    `;
  }

  if (["M08", "M09"].includes(missionId)) {
    const placeholder = missionId === "M08"
      ? "MOT DE PASSE DU COURRIER"
      : "NOM DE CODE DE L'OPÉRATION";
    const objective = currentPlayer && currentPlayer.intelObjectives
      ? currentPlayer.intelObjectives[missionId]
      : null;
    const hint = objective && objective.hint
      ? objective.hint
      : "Renseignement à identifier auprès des autres agents.";
    const holderCount = Number(objective && objective.holderCount || 0);
    const waitingForHolder = objective?.availability === "WAITING_FOR_HOLDER";
    return `
      <div class="notice compact intel-objective">
        <div class="eyebrow">RENSEIGNEMENT RECHERCHÉ</div>
        <strong>${esc(hint)}</strong>
        ${waitingForHolder ? '<p class="muted compact-text">Aucun autre détenteur disponible pour le moment. Le Centre réévaluera la situation lors des inscriptions. Contactez l’organisateur ou abandonnez sans points. Si vous connaissez déjà le renseignement, vous pouvez toujours le transmettre.</p>' : ""}
        ${holderCount ? `<p class="muted compact-text">Ce renseignement est détenu par ${holderCount} agent${holderCount > 1 ? "s" : ""} actif${holderCount > 1 ? "s" : ""} dans cette partie.</p>` : ""}
      </div>
      <div class="mission-form">
        <input class="input compact-input" id="intel-${missionId}" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="characters">
        <button class="button primary mission-action" data-action="submit-intel" data-mission="${missionId}">TRANSMETTRE</button>
      </div>
      ${abandonButton(missionId)}
    `;
  }

  return abandonButton(missionId);
}

function personalMissionCard(missionId) {
  const meta = MISSION_META[missionId] || {};
  const state = currentPlayer && currentPlayer.missions ? (currentPlayer.missions[missionId] || {}) : {};
  const visual = meta.imageUrl || APP_META.defaultMissionImageUrl || "";
  const progress = missionProgressText(missionId, state);
  const stats = personalMissionStats();
  const isNew = lastRenderedPersonalMissionId && lastRenderedPersonalMissionId !== missionId;

  return `
    ${isNew ? `<div class="mission-arrival">NOUVELLE MISSION REÇUE</div>` : ""}
    <article class="mission-focus-card" data-mission-card="${esc(missionId)}" data-status="ACTIVE">
      ${visual ? `<img class="mission-focus-image" src="${esc(visual)}" alt="" onerror="this.remove()">` : ""}
      <div class="mission-focus-inner">
        <div class="mission-kicker">MISSION PERSONNELLE · ${stats.treated + 1}/${stats.total}</div>
        <div class="mission-focus-title-row">
          <h2>${esc(meta.icon || "◆")} ${esc(meta.name || missionId)}</h2>
          <span class="badge live">EN COURS</span>
        </div>
        <p class="mission-brief">${esc(missionId === "M13" && (state.destinationMode === "ASSIGNED_PAIR_V1" || currentSession?.courseExpressMode === "ASSIGNED_PAIR_V1") ? SpyCourseDestinations.brief(state, currentSession) : meta.instruction || "")}</p>
        <div class="badges compact-badges">
          <span class="badge">+${Number(meta.points || meta.pointsAgent || 0)} PTS PERSO</span>
          ${Number(meta.pointsAgency || 0) > 0 ? `<span class="badge live">${missionId === "M14" ? `VOL ${Number(meta.pointsAgency || 0)} PTS AGENCE` : `+${Number(meta.pointsAgency || 0)} PTS AGENCE`}</span>` : ""}
          ${progress ? `<span class="badge">${esc(progress)}</span>` : ""}
        </div>
        ${personalMissionActionHtml(missionId, state)}
      </div>
    </article>
  `;
}

function helperContactHtml() {
  return `
    <div class="mission-form helper-contact-form">
      <label class="eyebrow">AIDER À REFORMER LA CELLULE</label>
      <input class="input compact-input" id="familyTarget" placeholder="Code d'un collègue de votre agence" autocomplete="off" autocapitalize="characters">
      <button class="button primary mission-action" data-action="family-contact">AUTHENTIFIER UN COLLÈGUE</button>
    </div>
  `;
}

function completedPersonalFlowHtml() {
  const stats = personalMissionStats();
  const visual = currentPlayer && currentPlayer.agencyLogoUrl ? currentPlayer.agencyLogoUrl : "";
  return `
    <article class="mission-focus-card mission-complete-flow">
      ${visual ? `<div class="final-agency-mark"><img src="${esc(visual)}" alt=""></div>` : ""}
      <div class="mission-focus-inner">
        <div class="mission-kicker">DOSSIER PERSONNEL CLOS</div>
        <h2>Votre agence a encore besoin de vous.</h2>
        <p class="mission-brief">Vous avez traité toutes vos missions personnelles. Aidez maintenant vos collaborateurs à terminer leurs objectifs, partagez vos renseignements et répondez aux demandes d'authentification.</p>
        <div class="badges compact-badges">
          <span class="badge live">${stats.complete} accomplie${stats.complete > 1 ? "s" : ""}</span>
          ${stats.abandoned ? `<span class="badge abandoned">${stats.abandoned} abandonnée${stats.abandoned > 1 ? "s" : ""}</span>` : ""}
          ${stats.failed ? `<span class="badge finished">${stats.failed} échouée${stats.failed > 1 ? "s" : ""}</span>` : ""}
        </div>
        ${helperContactHtml()}
        <button class="button scan-secondary mission-action" data-action="scan-qr">SCANNER UN POINT POUR AIDER</button>
      </div>
    </article>
  `;
}

function agencyOperationId() {
  const enabledIds = AGENCY_IDS.filter(id =>
    MISSION_META[id] &&
    MISSION_META[id].enabled !== false
  );

  // Priorité normale :
  // afficher la mission collective réellement jouable.
  for (const id of enabledIds) {
    const status = String(
      agencyMissionState(id).status || "LOCKED"
    ).toUpperCase();

    if (["ACTIVE", "AVAILABLE"].includes(status)) {
      return id;
    }
  }

  // Si aucune mission n'est encore active,
  // afficher la prochaine mission LOCKED lorsque
  // les étapes collectives précédentes sont terminées.
  for (let i = 0; i < enabledIds.length; i += 1) {
    const id = enabledIds[i];

    const status = String(
      agencyMissionState(id).status || "LOCKED"
    ).toUpperCase();

    if (status !== "LOCKED") continue;

    const previousIds = enabledIds.slice(0, i);

    const previousDone = previousIds.every(previousId => {
      const previousStatus = String(
        agencyMissionState(previousId).status || "LOCKED"
      ).toUpperCase();

      return [
        "COMPLETE",
        "FAILED",
        "DISABLED"
      ].includes(previousStatus);
    });

    if (previousDone) {
      return id;
    }
  }

  return "";
}

function rendezvousRemainingMsClient(state) {
  if (
    !state ||
    state.startedGameElapsedMs === null ||
    state.startedGameElapsedMs === undefined
  ) {
    return null;
  }

  const started =
    Number(state.startedGameElapsedMs);

  if (!Number.isFinite(started)) {
    return null;
  }

  const durationMs =
    Math.max(
      10,
      Number(state.windowSeconds || 300)
    ) * 1000;

  const currentElapsed =
    currentSession
      ? elapsedMs(currentSession)
      : started;

  return Math.max(
    0,
    durationMs -
      Math.max(
        0,
        currentElapsed - started
      )
  );
}

function agencyOperationHtml() {
  const missionId = agencyOperationId();
  if (!missionId) return "";
  const meta = MISSION_META[missionId] || {};
  const state = agencyMissionState(missionId);
  const status = String(state.status || "ACTIVE").toUpperCase();
  const visual = meta.imageUrl || APP_META.defaultMissionImageUrl || "";
  let action = "";

  if (status === "LOCKED") {
    action = `
      <div class="notice compact">
        <strong>OPÉRATION EN ATTENTE</strong><br>
        Cette mission est identifiée par votre agence mais
        son déclencheur opérationnel n'est pas encore rempli.
      </div>
      <p class="muted compact-text mission-help">
        Elle deviendra automatiquement active dès que les
        conditions nécessaires seront réunies.
      </p>
    `;
  } else if (missionId === "M02") {
    action = `<div class="notice compact">Cellule reformée : <strong>${esc(state.progressValue || "0/?")}</strong>. Cette opération se valide automatiquement.</div>`;
  } else if (missionId === "M10") {
    const required =
      Number(
        state.requiredParticipants || 0
      );

    const seconds =
      Number(
        state.windowSeconds || 300
      );

    const remaining =
      rendezvousRemainingMsClient(state);

    const countdownStarted =
      remaining !== null;

    action = `
      <div class="notice compact">
        <strong>Rassemblement général.</strong><br>
        Tous les agents actifs de votre agence
        doivent scanner ce point avant la fin
        du délai.<br>
        <strong>
          La liste des participants est figée
          au premier scan.
        </strong>
      </div>

      ${
        countdownStarted
          ? `
            <div class="flash-countdown-wrap">
              <div
                class="eyebrow"
                id="rendezvousCountdownLabel"
              >
                RENDEZ-VOUS SE FERME DANS
              </div>

              <div
                class="flash-countdown"
                id="rendezvousCountdown"
              >
                ${formatCountdown(remaining)}
              </div>

              <div class="muted">
                ${esc(
                  state.progressValue ||
                  `0/${required || "?"}`
                )}
                agents présents
              </div>
            </div>
          `
          : `
            <div class="notice compact">
              EN ATTENTE DU PREMIER AGENT
              <br>
              Premier scan =
              départ des ${Math.round(seconds / 60)}
              minutes.
            </div>
          `
      }

      ${scannerButton(
        "SCANNER LE POINT DE RENDEZ-VOUS",
        missionId
      )}
    `;
  } else if (missionId === "M15") {

    const count =
      Number(
        state.validatedCount ||
        Object.keys(
          state.participantsByPlayer || {}
        ).length ||
        0
      );

    const statusM15 =
      String(
        state.status || ""
      ).toUpperCase();

    const remaining =
      triangulationRemainingMsClient(state);

    const started =
      statusM15 === "ACTIVE" &&
      remaining !== null;

    action = `
      <div class="notice compact">

        <strong>3 AGENTS · 3 LIEUX</strong>

        <br>

        Trois agents distincts de votre agence
        doivent scanner trois QR de terrain
        différents.

        <br>

        <strong>
          Le premier scan déclenche
          les 7 minutes.
        </strong>

      </div>

      ${
        started
          ? `
            <div class="flash-countdown-wrap">

              <div class="eyebrow">
                SIGNAL PERDU DANS
              </div>

              <div
                class="flash-countdown"
                id="triangulationCountdown"
              >
                ${formatCountdown(remaining)}
              </div>

              <div class="muted">
                ${count}/3 positions validées
              </div>

            </div>
          `
          : `
            <div class="notice compact">
              <strong>${count}/3</strong>
              · EN ATTENTE DU PREMIER SCAN
            </div>
          `
      }

      ${scannerButton(
        "SCANNER UN POINT DE TRIANGULATION",
        "M15"
      )}
    `;

  } else if (missionId === "M11") {

    const remaining =
      flashRemainingMsClient(state);

    const assignments =
      state.assignments || {};

    const assignment =
      assignments[
        currentPlayerId
      ] || null;

    const flashPrivate =
      currentPlayer &&
      currentPlayer.flashM11
        ? currentPlayer.flashM11
        : {};

    const required =
      Number(
        state.requiredParticipants ||
        Object.keys(assignments).length ||
        0
      );

    const validated =
      Number(
        state.validatedCount ||
        0
      );

    action = `
      <div class="flash-countdown-wrap">

        <div class="eyebrow">
          FLASH TRANSMISSION SE FERME DANS
        </div>

        <div
          class="flash-countdown"
          id="flashCountdown"
        >
          ${formatCountdown(remaining)}
        </div>

        <div class="muted">
          ${validated}/${required || "?"}
          agents authentifiés
        </div>

      </div>

      <div class="notice compact">

        <strong>
          PROTOCOLE D'ÉCHANGE
        </strong>

        <br>

        Scannez votre poste assigné.

        <br>

        Vous recevrez un code destiné
        à un autre agent de votre agence.

        <br>

        Transmettez-le-lui, puis retrouvez
        le collègue qui possède
        votre propre code.

      </div>

      ${
        assignment
          ? `

            <div class="notice compact">

              <strong>
                VOTRE POSTE :
                ${esc(
                  assignment.locationId ||
                  "?"
                )}
              </strong>

              <br>

              ${esc(
                assignment.locationName ||
                assignment.locationId ||
                ""
              )}

            </div>

            ${
              assignment.validated

                ? `
                  <div class="notice compact success">

                    <strong>
                      CODE PERSONNEL AUTHENTIFIÉ
                    </strong>

                    <br>

                    Votre partie de la transmission
                    est sécurisée.

                  </div>
                `

                : assignment.scanned

                  ? `
                    <div class="mission-form">

                      ${
                        flashPrivate.receivedCode

                          ? `
                            <div class="notice compact success">

                              <strong>
                                FLASH INTERCEPTÉ
                              </strong>

                              <br><br>

                              CODE :
                              <strong>
                                ${esc(
                                  flashPrivate.receivedCode
                                )}
                              </strong>

                              <br>

                              À TRANSMETTRE À :
                              <strong>
                                Agent ${esc(
                                  flashPrivate.recipientAgentCode ||
                                  "?"
                                )}
                              </strong>

                              <br><br>

                              Retrouvez cet agent
                              et communiquez-lui ce code.

                            </div>
                          `

                          : `
                            <div class="notice compact">
                              Réception du flash…
                            </div>
                          `
                      }

                      <div class="notice compact">

                        <strong>
                          VOTRE CODE PERSONNEL
                        </strong>

                        <br>

                        Un autre agent de votre agence
                        le détient.

                        Retrouvez-le puis encodez ici
                        le code qu'il vous communique.

                      </div>

                      <input
                        class="input compact-input"
                        id="answer-M11"
                        placeholder="VOTRE CODE PERSONNEL"
                        autocomplete="off"
                        autocapitalize="characters"
                      >

                      <button
                        class="button primary mission-action"
                        data-action="submit-answer"
                        data-mission="M11"
                      >
                        AUTHENTIFIER MON CODE
                      </button>

                    </div>
                  `

                  : `
                    <div class="notice compact">

                      Rejoignez votre poste assigné
                      et scannez son QR.

                    </div>

                    ${scannerButton(
                      "SCANNER MON POSTE",
                      missionId
                    )}
                  `
            }
          `

          : `
            <div class="notice compact">
              AFFECTATION EN COURS…
            </div>
          `
      }
    `;
  } else if (missionId === "M12") {
    if (currentSession?.checkmateLetters?.version === 1) return "";
    action = `
      <div class="checkmate-grid">
        <input class="input compact-input" id="check-target" placeholder="IDENTITÉ DE LA CIBLE">
        <input class="input compact-input" id="check-location" placeholder="VILLE DE L'OPÉRATION">
        <input class="input compact-input" id="check-time" placeholder="HEURE DU RENDEZ-VOUS · HH:MM">
        <input class="input compact-input" id="check-code" placeholder="MOT DE PASSE DU COURRIER">
      </div>
      <button class="button primary mission-action" data-action="checkmate">TRANSMETTRE CHECKMATE</button>
    `;
  }

  return `
    <div class="mission-section-title agency-title">OPÉRATION D'AGENCE</div>
    <article class="agency-focus-card status-${status.toLowerCase()}" data-mission-card="${esc(missionId)}" data-status="${esc(status)}">
      ${visual ? `<img class="agency-operation-image" src="${esc(visual)}" alt="" onerror="this.remove()">` : ""}
      <div class="mission-focus-inner">
        <div class="mission-kicker">PRIORITÉ COLLECTIVE</div>
        <div class="mission-focus-title-row">
          <h3>${esc(meta.icon || "◆")} ${esc(meta.name || missionId)}</h3>
          <span class="badge ${statusClass(status)}">${esc(statusLabel(status))}</span>
        </div>
        ${missionId !== "M11" ? `<p>${esc(meta.instruction || "")}</p>` : ""}
        ${action}
      </div>
    </article>
  `;
}


function renderFinalResultsScreen() {
  if(currentSession?.classicV3) {
    const host=document.getElementById("missionBoard"); if(!host)return;
    host.innerHTML='<section class="card"><h2>Partie terminée</h2><p>Les actions sont arrêtées. Le classement sera affiché après révélation par la régie.</p><div id="v3-final-ranking" class="v3-table-scroll"></div></section>';
    const sid=currentPlayerSessionId;
    if(finalV3Rows)SpyClassicV3.ranking(document.getElementById("v3-final-ranking"),finalV3Rows);
    if(finalV3Session!==sid){finalV3Session=sid;playerUnsubs.push(db.collection("sessions").doc(sid).collection("public").doc("resultsV3").onSnapshot(snap=>{
      const target=document.getElementById("v3-final-ranking");if(snap.exists&&target&&currentPlayerSessionId===sid){finalV3Rows=snap.data().ranking;SpyClassicV3.ranking(target,finalV3Rows);}
    }));}
    return;
  }

  if (
    !currentSession ||
    !currentPlayer
  ) {
    return;
  }

  const storedFinal =
    currentSession.finalScores &&
    typeof currentSession.finalScores === "object"
      ? currentSession.finalScores
      : {};

  const finalScores = {};

  AGENCIES.forEach(id => {

    if (
      storedFinal[id] !== undefined &&
      storedFinal[id] !== null
    ) {

      finalScores[id] =
        Number(
          storedFinal[id] || 0
        );

    } else {

      finalScores[id] =
        Number(
          currentScores[id] &&
          currentScores[id].score ||
          0
        );
    }
  });

  const ranking =
    AGENCIES
      .map(id => ({
        agencyId: id,
        score:
          Number(
            finalScores[id] || 0
          )
      }))
      .sort((a, b) =>
        b.score - a.score ||
        AGENCIES.indexOf(a.agencyId) -
        AGENCIES.indexOf(b.agencyId)
      );

  const bestScore =
    ranking.length
      ? ranking[0].score
      : 0;

  const winners =
    ranking
      .filter(row =>
        row.score === bestScore
      )
      .map(row =>
        row.agencyId
      );

  const ownAgency =
    String(
      currentPlayer.agencyId || ""
    ).toUpperCase();

  const ownWon =
    winners.includes(
      ownAgency
    );

  const winnerText =
    winners.length === 1
      ? `FÉLICITATIONS À L'AGENCE ${winners[0]} !`
      : `VICTOIRE EX ÆQUO : ${winners.join(" · ")}`;

  const subtitle =
    winners.length === 1
      ? (
          ownWon
            ? "Votre agence remporte l'opération."
            : `L'agence ${winners[0]} remporte l'opération.`
        )
      : (
          ownWon
            ? "Votre agence partage la victoire."
            : "Plusieurs agences terminent avec le même score."
        );

  if (winners.length === 1) {
    setAccent(
      COLORS[winners[0]] ||
      COLORS[ownAgency]
    );
  }

  app.innerHTML = `
    <div class="shell player-shell">
      <div class="wrap narrow">

        <section
          class="hero"
          style="text-align:center"
        >

          <div class="eyebrow">
            SPY PARTY // FIN DE L'OPÉRATION
          </div>

          <h1>
            ${esc(winnerText)}
          </h1>

          <p class="muted">
            ${esc(subtitle)}
          </p>

        </section>

        <section class="card">

          <div
            class="eyebrow"
            style="text-align:center"
          >
            CLASSEMENT FINAL
          </div>

          <div
            style="
              font-size:3rem;
              text-align:center;
              margin:14px 0 22px
            "
          >
            ★
          </div>

          <div class="scores">

            ${ranking.map(
              (row, index) => `

                <div
                  class="score-row ${
                    row.agencyId === ownAgency
                      ? "own-agency"
                      : ""
                  }"
                >

                  <div class="score-top">

                    <div
                      class="score-name"
                      style="color:${COLORS[row.agencyId]}"
                    >
                      ${index + 1}. ${esc(row.agencyId)}
                    </div>

                    <div class="muted">
                      ${
                        index === 0 &&
                        winners.length === 1
                          ? "AGENCE GAGNANTE"
                          : (
                              winners.includes(row.agencyId)
                                ? "VICTOIRE EX ÆQUO"
                                : (
                                    row.agencyId === ownAgency
                                      ? "VOTRE AGENCE"
                                      : "CLASSEMENT FINAL"
                                  )
                            )
                      }
                    </div>

                    <div class="score-value">
                      ${row.score} PTS
                    </div>

                  </div>

                </div>

              `
            ).join("")}

          </div>

        </section>

        <section
          class="card"
          style="text-align:center"
        >

          <div class="eyebrow">
            DOSSIER CLOS
          </div>

          <h2>
            Merci à tous les agents.
          </h2>

          <p class="muted">
            L'opération Spy Party est terminée.
          </p>

        </section>

      </div>
    </div>
  `;
}


function renderMissionBoard() {
  window.SpyClassicV3?.player({host:document.getElementById("classicAgencyReady"),session:currentSession,player:currentPlayer,missions:currentAgencyMissions,call,sessionId:currentPlayerSessionId,playerId:currentPlayerId,errorText});
  const box = document.getElementById("missionBoard");
  if (!box || !currentPlayer) return;

  const missionId = activePersonalMissionId();
  const stats = personalMissionStats();
  const previousMissionId = lastRenderedPersonalMissionId;

  box.innerHTML = `
    <div id="missionMessage" class="mission-feedback-top">
      ${missionFeedback ? `<div class="notice ${esc(missionFeedback.type || "")}">${esc(missionFeedback.text || "")}</div>` : ""}
    </div>
    <div class="mission-progress-strip">
      <span>${stats.treated}/${stats.total} missions traitées</span>
      <span>${stats.complete} réussies${stats.abandoned ? ` · ${stats.abandoned} abandonnées` : ""}</span>
    </div>
    ${
      missionId
        ? personalMissionCard(missionId)
        : (
            stats.total > 0 &&
            stats.treated >= stats.total
          )
          ? completedPersonalFlowHtml()
          : `
            <article class="mission-focus-card">
              <div class="mission-focus-inner">
                <div class="mission-kicker">
                  DOSSIER PERSONNEL
                </div>
                <h2>Nouvelle mission en préparation…</h2>
                <p class="mission-brief">
                  Votre dossier personnel n'est pas encore terminé.
                  Le Centre synchronise votre prochain objectif.
                </p>
                <div class="notice compact">
                  ${stats.treated}/${stats.total} missions traitées
                </div>
              </div>
            </article>
          `
    }
    ${agencyOperationHtml()}
  `;

  if (missionId && previousMissionId !== missionId) {
    lastRenderedPersonalMissionId = missionId;
  }
}

function renderIntel() {

  const box =
    document.getElementById(
      "acquiredIntel"
    );

  if (
    !box ||
    !currentPlayer
  ) {
    return;
  }


  const confidential =
    Array.isArray(
      currentPlayer.confidentialIntel
    )
      ? currentPlayer.confidentialIntel
      : [];


  const acquired =
    Array.isArray(
      currentPlayer.acquiredIntel
    )
      ? currentPlayer.acquiredIntel
      : [];


  /*
   * Sécurité pour les anciennes sessions :
   * si secretIntelValue existe mais n'est pas
   * déjà dans confidentialIntel, on l'ajoute.
   */
  const initialFallback = [];

  if (currentPlayer.secretIntelValue) {

    const value =
      String(
        currentPlayer.secretIntelValue
      ).trim();

    const alreadyPresent =
      confidential.some(
        item =>
          item &&
          String(
            item.value || ""
          ).trim().toUpperCase() ===
          value.toUpperCase()
      );

    if (!alreadyPresent) {

      initialFallback.push({
        id:
          currentPlayer.secretIntelId ||
          "INITIAL",

        label:
          "RENSEIGNEMENT CONFIDENTIEL",

        category:
          currentPlayer.secretIntelCategory ||
          "INTEL",

        value,

        source:
          "DOSSIER INITIAL"
      });
    }
  }


  /*
   * On rassemble toutes les sources.
   */
  const combined = [
    ...initialFallback,
    ...confidential,
    ...acquired
  ];


  /*
   * Déduplication par catégorie + valeur.
   * Ainsi un même renseignement ne s'affiche
   * pas deux fois s'il a plusieurs origines.
   */
  const seen =
    new Set();

  const intel =
    combined.filter(item => {

      if (
        !item ||
        !item.value
      ) {
        return false;
      }

      const category =
        String(
          item.category ||
          "INTEL"
        )
          .trim()
          .toUpperCase();

      const value =
        String(
          item.value
        )
          .trim()
          .toUpperCase();

      const key =
        `${category}::${value}`;

      if (seen.has(key)) {
        return false;
      }

      seen.add(key);

      return true;
    });


  box.innerHTML =
    intel.length

      ? intel.map(item => {

          const title =
            item.label ||
            item.category ||
            "RENSEIGNEMENT";

          const source =
            item.sourceMission ||
            item.source ||
            "";

          return `
            <div class="intel-line">

              <span class="eyebrow">
                ${esc(title)}
              </span>

              <strong>
                ${esc(item.value || "")}
              </strong>

              ${
                source
                  ? `
                    <span class="muted">
                      ${esc(source)}
                    </span>
                  `
                  : ""
              }

            </div>
          `;
        }).join("")

      : `
          <p class="muted">
            Aucun renseignement disponible
            pour le moment.
          </p>
        `;
  refreshCollectedInfoPlayer();
}

function renderProtocol() {
  const box = document.getElementById("recognitionProtocol");
  if (!box || !currentPlayer) return;
  const p = currentPlayer.recognitionProtocol || {};
  box.innerHTML = `
    <div class="protocol-line"><span>APPROCHE</span><strong>${esc(p.approachPhrase || "—")}</strong></div>
    <div class="protocol-line"><span>RÉPONSE</span><strong>${esc(p.confirmationPhrase || "—")}</strong></div>
    <div class="protocol-line"><span>GESTE</span><strong>${esc(p.gesture || "—")}</strong></div>
  `;
}

function notificationTimeLabel(value) {
  const ms = timestampMs(value);
  if (!ms) return "";
  try {
    return new Date(ms).toLocaleTimeString("fr-BE", { hour: "2-digit", minute: "2-digit" });
  } catch (_) {
    return "";
  }
}

function updateNotificationBadge() {
  const genericUnread = currentNotifications.filter(row => {
    const type = String(row.type || "").toUpperCase();
    return !["M01_REQUEST", "M07_REQUEST"].includes(type) && row.read !== true;
  }).length;
  const pendingRequests = currentNotifications.filter(row => row.status === "PENDING" && ["M01_REQUEST", "M07_REQUEST"].includes(String(row.type || "").toUpperCase())).length;
  const count = genericUnread + pendingRequests;
  const badge = document.getElementById("notificationCount");
  if (badge) {
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.hidden = count <= 0;
  }
  const bell = document.getElementById("notificationBell");
  if (bell) {
    bell.classList.toggle("has-notifications", count > 0);
    bell.setAttribute("aria-label", count > 0
      ? `Notifications : ${genericUnread} message(s) non lu(s), ${pendingRequests} demande(s) à confirmer`
      : "Notifications : aucun message non lu ni demande en attente");
  }
}

function showNotificationToast(row) {
  const type = String(row.type || "").toUpperCase();
  if (["M01_REQUEST", "M07_REQUEST"].includes(type)) return;
  let toast = document.getElementById("notificationToast");
  if (!toast) {
    toast = document.createElement("button");
    toast.id = "notificationToast";
    toast.className = "notification-toast";
    toast.type = "button";
    document.body.appendChild(toast);
  }
  const priority = String(row.priority || "INFO").toLowerCase();
  toast.className = `notification-toast ${priority}`;
  toast.innerHTML = `<strong>${esc(row.title || "TRANSMISSION")}</strong><span>${esc(row.message || "")}</span>`;
  toast.hidden = false;
  toast.onclick = () => {
    openPlayerNotifications();
    toast.hidden = true;
  };
  clearTimeout(showNotificationToast.timer);
  showNotificationToast.timer = setTimeout(() => { toast.hidden = true; }, row.priority === "URGENT" ? 9000 : 6000);
}

async function markNotificationsRead() {
  if (!currentPlayerSessionId || !currentPlayerId) return;
  try {
    await call("markNotificationsRead")({ sessionId: currentPlayerSessionId, playerId: currentPlayerId });
  } catch (error) {
    console.warn("markNotificationsRead", error);
  }
}

function renderNotifications() {
  const box = document.getElementById("notifications");
  if (!box) {
    updateNotificationBadge();
    return;
  }

  const pending = currentNotifications
    .filter(row => row.status === "PENDING" && ["M01_REQUEST", "M07_REQUEST"].includes(String(row.type || "").toUpperCase()));

  const feed = currentNotifications
    .filter(row => !["M01_REQUEST", "M07_REQUEST"].includes(String(row.type || "").toUpperCase()))
    .sort((a, b) => timestampMs(b.createdAt) - timestampMs(a.createdAt));

  const pendingHtml = pending.length ? `
    <div class="notification-section-title">ACTIONS REQUISES</div>
    ${pending.map(row => {
      if (row.type === "M01_REQUEST") {
        const code = displayAgentCode(currentPlayer ? currentPlayer.agencyId : "", row.fromCode || "");
        return `
          <div class="notice alert-card important">
            <strong>AUTHENTIFICATION INTERNE</strong><br>
            Agent ${esc(code)} attend votre authentification réciproque.
            <button class="button primary notification-action" data-family-code="${esc(row.fromCode || "")}">AUTHENTIFIER ${esc(code)}</button>
          </div>
        `;
      }
      return `
        <div class="notice alert-card important">
          <strong>AUTHENTIFICATION ÉTRANGÈRE</strong><br>
          Agent ${esc(row.fromCode)} · ${esc(row.fromAgency || "")}
          <button class="button primary notification-action" data-contact="${esc(row.contactId)}">CONFIRMER LE CONTACT</button>
          ${currentSession?.classicV3 ? `<button class="button notification-action" data-reject-contact="${esc(row.contactId)}">REFUSER</button>` : ""}
        </div>
      `;
    }).join("")}
  ` : "";

  const feedHtml = feed.length ? `
    <div class="notification-section-title">FIL DU RÉSEAU</div>
    <div class="notification-feed">
      ${feed.map(row => {
        const priority = String(row.priority || "INFO").toLowerCase();
        return `
          <article class="notification-item ${priority} ${row.read === true ? "read" : "unread"}">
            <div class="notification-item-top">
              <strong>${esc(row.title || "TRANSMISSION")}</strong>
              <span>${esc(notificationTimeLabel(row.createdAt))}</span>
            </div>
            <p>${esc(row.message || "")}</p>
          </article>
        `;
      }).join("")}
    </div>
  ` : `<p class="muted">Aucune transmission reçue pour le moment.</p>`;

  box.innerHTML = `${pendingHtml}${feedHtml}`;
  const urgent = document.getElementById("classicPendingContacts");
  if(urgent) {urgent.innerHTML=pendingHtml;urgent.hidden=!pending.length;}
  updateNotificationBadge();
}

function updatePlayerHeader() {
  if (!currentPlayer) return;
  const score = document.getElementById("myScore");
  if (score) score.textContent = Number(currentPlayer.score || 0);
  const sessionBadge = document.getElementById("playerSessionStatus");
  if (sessionBadge && currentSession) {
    sessionBadge.textContent = statusLabel(currentSession.status);
    sessionBadge.className = `badge ${statusClass(currentSession.status)}`;
  }
  const timer = document.getElementById("playerTimer");
  if (timer && currentSession) timer.textContent = formatDuration(elapsedMs(currentSession));
}

function switchTab(tab) {
  document.querySelectorAll("[data-panel]").forEach(el => {
    el.hidden = el.dataset.panel !== tab;
  });
  document.querySelectorAll(".bottom-nav button").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
    btn.setAttribute?.("aria-pressed", String(btn.dataset.tab === tab));
  });
}

function openPlayerNotifications() {
  switchTab("alerts");
  const title = document.getElementById("notificationsTitle");
  title?.scrollIntoView?.({ block: "start" });
  title?.focus?.({ preventScroll: true });
  // Mark only on an intentional opening; pending contact requests stay actionable.
  // No delayed callback can accidentally act on a replacement terminal.
  markNotificationsRead();
}

function openCollectedInfoForm() {
  switchTab("missions");
  refreshCollectedInfoPlayer();
  document.getElementById("collectedInfoPlayer")?.scrollIntoView?.({ block: "start" });
  const input = document.getElementById("collectedInfoPhrase");
  const target = input && !input.disabled ? input : document.getElementById("collectedInfoTitle");
  target?.focus?.({ preventScroll: true });
}

function parseLocationQr(rawValue) {
  return SpyLocationQr.parse(rawValue, location.origin);
}

function parseAgentQr(rawValue) {
  const raw = String(rawValue || "").trim();
  if (!raw) return "";

  // Token brut Firebase V0.8.3 :
  // opaque, alphanumérique et SENSIBLE À LA CASSE.
  if (/^[A-Za-z0-9_-]{16,128}$/.test(raw)) {
    return raw;
  }

  // URL complète de carte agent : ?t=<token>
  try {
    const url = new URL(raw, location.origin);
    const token = String(url.searchParams.get("t") || "").trim();

    if (/^[A-Za-z0-9_-]{16,128}$/.test(token)) {
      return token;
    }
  } catch (_) {}

  // Compatibilité ancienne génération TOKEN-...
  const legacy = raw.match(
    /(?:^|[?&=/])(TOKEN-[A-Za-z0-9-]+)(?:$|[&#/])/
  );

  return legacy ? legacy[1] : "";
}

async function processScannedAgent(targetToken) {
  const sessionId = currentPlayerSessionId;
  const playerId = currentPlayerId;
  if (!sessionId || !playerId || !currentPlayer) return;
  closeQrScanner();
  switchTab("missions");
  missionMessage("Analyse de la carte étrangère…", "pending");
  try {
    const response = await call("submitInfiltration")({ sessionId, playerId, targetToken });
    const intel = response.data && response.data.intelReward;
    const suffix = intel && intel.value ? ` Renseignement obtenu : ${intel.value}` : "";
    missionMessage((response.data.message || "Infiltration réussie.") + suffix, "success");
  } catch (error) {
    missionMessage(errorText(error), "error");
  }
}

let qrScanGeneration = 0;
let locationScanPending = false;
let locationRenderGeneration = 0;
function closeQrScanner() {
  qrScanGeneration++;
  if (qrScannerLoop) {
    clearInterval(qrScannerLoop);
    qrScannerLoop = null;
  }
  if (qrScannerStream) {
    qrScannerStream.getTracks().forEach(track => track.stop());
    qrScannerStream = null;
  }
  const modal = document.getElementById("qrScannerModal");
  if (modal) modal.remove();
}

async function processScannedLocation(locationScan, scanContext = null) {
  if (locationScanPending || !currentPlayer || !currentPlayerSessionId || !currentPlayerId) return;
  if (scanContext && (scanContext.generation !== qrScanGeneration ||
      scanContext.sessionId !== currentPlayerSessionId || scanContext.playerId !== currentPlayerId)) return;
  let scanFields;
  try { scanFields = SpyLocationQr.fields(locationScan); }
  catch (_) { missionMessage("QR de lieu invalide. Scannez le QR complet.", "error"); return; }
  const sessionId = currentPlayerSessionId, playerId = currentPlayerId, player = currentPlayer;
  const missionId = scanContext?.missionId || "";
  locationScanPending = true;
  closeQrScanner();
  stopPlayerListeners();
  try { await renderLocation(sessionId, playerId, player, scanFields, missionId); }
  finally { locationScanPending = false; }
}

async function openQrScanner(contextMissionId = "") {
  closeQrScanner();
  const scanContext = Object.freeze({ generation: qrScanGeneration,
    sessionId: currentPlayerSessionId, playerId: currentPlayerId, missionId: contextMissionId });

  const meta = contextMissionId ? (MISSION_META[contextMissionId] || {}) : {};
  const agentMode = meta.type === "INFILTRATION";
  const title = agentMode
    ? "Scanner une carte agent"
    : contextMissionId
      ? `Scanner pour ${meta.name || "la mission"}`
      : "Scanner un point de terrain";

  const modal = document.createElement("div");
  modal.id = "qrScannerModal";
  modal.className = "qr-scanner-modal";
  modal.innerHTML = `
    <div class="qr-scanner-sheet">
      <div class="qr-scanner-head">
        <div>
          <div class="eyebrow">${agentMode ? "LECTEUR QR AGENT" : "LECTEUR QR TERRAIN"}</div>
          <h2>${esc(title)}</h2>
        </div>
        <button class="button qr-close" type="button">FERMER</button>
      </div>
      <div class="qr-video-wrap">
        <video id="qrVideo" playsinline muted></video>
        <div class="qr-reticle"></div>
      </div>
      <div id="qrScannerStatus" class="notice compact">Initialisation de la caméra…</div>
      ${agentMode ? `
        <div class="mission-form qr-manual">
          <label class="eyebrow">SECOURS · LIEN OU TOKEN DE LA CARTE</label>
          <input id="qrManualLocation" class="input compact-input" placeholder="Collez le lien QR de l'agent" autocomplete="off" autocapitalize="none">
          <button id="qrManualSubmit" class="button" type="button">VALIDER LA CARTE</button>
        </div>
      ` : ""}
      ${agentMode ? `
        <div class="mission-form">
          <button
            id="qrAgentPhotoButton"
            class="button primary"
            type="button"
          >
            📷 PHOTOGRAPHIER LE QR
          </button>

          <input
            id="qrAgentPhotoInput"
            type="file"
            accept="image/*"
            capture="environment"
            hidden
          >
        </div>
      ` : ""}
      <p class="muted scanner-help">${agentMode ? "Si le lecteur intégré n'est pas disponible, utilisez l'appareil photo habituel du téléphone : Spy Party reconnaîtra la carte étrangère sans remplacer votre identité." : "Si le lecteur intégré n'est pas disponible sur ce téléphone, vous pouvez toujours scanner le QR avec l'appareil photo habituel : le lien ouvrira Spy Party automatiquement."}</p>
    </div>
  `;
  document.body.appendChild(modal);

  modal.querySelector(".qr-close").onclick = closeQrScanner;
  modal.onclick = event => {
    if (event.target === modal) closeQrScanner();
  };

  // Only the separate agent-card fallback remains. No location text-entry path.
  const manual = document.getElementById("qrManualLocation");
  const manualSubmit = document.getElementById("qrManualSubmit");
  if (agentMode && manual && manualSubmit) manualSubmit.onclick = () => {
    const token = parseAgentQr(manual.value);
    if (!token) {
      document.getElementById("qrScannerStatus").innerHTML = "<strong>Carte non reconnue.</strong> Collez le lien complet de la carte.";
      return;
    }
    processScannedAgent(token);
  };

  if (agentMode) {
    const photoButton =
      document.getElementById("qrAgentPhotoButton");

    const photoInput =
      document.getElementById("qrAgentPhotoInput");

    if (photoButton && photoInput) {
      photoButton.onclick = () => {
        photoInput.value = "";
        photoInput.click();
      };

      photoInput.onchange = async () => {
        const file =
          photoInput.files &&
          photoInput.files[0];

        if (!file) return;

        const scannerStatus =
          document.getElementById("qrScannerStatus");

        scannerStatus.innerHTML =
          "<strong>Analyse de la photo…</strong>";

        try {
          const raw =
            await decodeQrFromPhoto(file);

          if (!raw) {
            scannerStatus.innerHTML =
              "<strong>QR non détecté.</strong> Reprenez la photo en cadrant uniquement la carte et avec une bonne lumière.";
            return;
          }

          const token =
            parseAgentQr(raw);

          if (!token) {
            scannerStatus.innerHTML =
              "<strong>QR détecté, mais ce n'est pas une carte agent Spy Party.</strong>";
            return;
          }

          scannerStatus.innerHTML =
            "<strong>Carte agent détectée.</strong> Analyse en cours…";

          await processScannedAgent(token);

        } catch (error) {
          scannerStatus.innerHTML =
            `<strong>Impossible de lire la photo.</strong> ${esc(errorText(error))}`;
        }
      };
    }
  }

  const status = document.getElementById("qrScannerStatus");
  const video = document.getElementById("qrVideo");

  if (
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    status.innerHTML =
      "<strong>Caméra inaccessible.</strong> Autorisez l'accès à la caméra pour scanner le QR.";
    return;
  }

  try {
    let detector = null;

    if ("BarcodeDetector" in window) {
      try {
        const formats =
          await BarcodeDetector.getSupportedFormats();

        if (formats.includes("qr_code")) {
          detector =
            new BarcodeDetector({
              formats: ["qr_code"]
            });
        }
      } catch (_) {}
    }

    const hasJsQr =
      typeof window.jsQR === "function";

    if (!detector && !hasJsQr) {
      status.innerHTML =
        "<strong>Lecteur QR indisponible.</strong> Rechargez Spy Party puis réessayez.";
      return;
    }

    const openedStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } }, audio: false
    });
    if (scanContext.generation !== qrScanGeneration) {
      openedStream.getTracks().forEach(track => track.stop());
      return;
    }
    qrScannerStream = openedStream;
    video.srcObject = openedStream;
    await video.play();
    if (scanContext.generation !== qrScanGeneration) {
      openedStream.getTracks().forEach(track => track.stop());
      return;
    }

    // Optimisation pour les petits QR des cartes agents.
    if (agentMode) {
      try {
        const track =
          qrScannerStream.getVideoTracks()[0];

        const capabilities =
          track && track.getCapabilities
            ? track.getCapabilities()
            : {};

        const advanced = {};

        if (
          Array.isArray(capabilities.focusMode) &&
          capabilities.focusMode.includes("continuous")
        ) {
          advanced.focusMode = "continuous";
        }

        if (
          capabilities.zoom &&
          typeof capabilities.zoom.min === "number" &&
          typeof capabilities.zoom.max === "number"
        ) {
          advanced.zoom = Math.min(
            capabilities.zoom.max,
            Math.max(
              capabilities.zoom.min,
              1.25
            )
          );
        }

        if (Object.keys(advanced).length) {
          await track.applyConstraints({
            advanced: [advanced]
          });
        }

      } catch (_) {
        // Certains navigateurs ne permettent pas de piloter le focus.
      }
    }

    status.textContent =
      agentMode
        ? "Cadrez la carte de l'agent étranger."
        : "Cadrez le QR du point de terrain.";

    const canvas =
      document.createElement("canvas");

    const ctx =
      canvas.getContext(
        "2d",
        { willReadFrequently: true }
      );

    const processRaw = async raw => {
      if (!raw || scanContext.generation !== qrScanGeneration) return false;

      if (agentMode) {
        const token =
          parseAgentQr(raw);

        if (!token) {
          status.innerHTML =
            "<strong>QR détecté, mais ce n'est pas une carte agent Spy Party.</strong>";
          return false;
        }

        status.innerHTML =
          "<strong>Carte agent détectée.</strong> Analyse en cours…";

        await processScannedAgent(token);
        return true;
      }

      const loc =
        parseLocationQr(raw);

      if (!loc) {
        status.innerHTML =
          parseAgentQr(raw)
            ? "<strong>Carte agent détectée.</strong> Elle est utilisable pendant une mission d'infiltration."
            : "<strong>QR détecté, mais ce n'est pas un point Spy Party.</strong>";

        return false;
      }

      status.innerHTML =
        `<strong>${esc(loc.locationId)} détecté.</strong> Connexion au point…`;

      await processScannedLocation(loc, scanContext);
      return true;
    };

    let detecting = false;

    qrScannerLoop =
      setInterval(async () => {
        if (
          detecting ||
          !video ||
          video.readyState < 2
        ) {
          return;
        }

        detecting = true;

        try {
          let raw = "";

          // Lecteur natif quand disponible.
          if (detector) {
            const codes =
              await detector.detect(video);

            if (codes && codes.length) {
              raw =
                codes[0].rawValue || "";
            }

          // Sinon décodeur JavaScript intégré.
          } else if (
            hasJsQr &&
            video.videoWidth &&
            video.videoHeight
          ) {
            const maxWidth = 720;

            const ratio =
              Math.min(
                1,
                maxWidth / video.videoWidth
              );

            canvas.width =
              Math.max(
                1,
                Math.round(
                  video.videoWidth * ratio
                )
              );

            canvas.height =
              Math.max(
                1,
                Math.round(
                  video.videoHeight * ratio
                )
              );

            ctx.drawImage(
              video,
              0,
              0,
              canvas.width,
              canvas.height
            );

            const imageData =
              ctx.getImageData(
                0,
                0,
                canvas.width,
                canvas.height
              );

            const result =
              window.jsQR(
                imageData.data,
                imageData.width,
                imageData.height,
                {
                  inversionAttempts:
                    "attemptBoth"
                }
              );

            if (result) {
              raw =
                result.data || "";
            }
          }

          if (raw) {
            await processRaw(raw);
          }

        } catch (_) {
          // Une image illisible pendant la mise au point est normale.
        } finally {
          detecting = false;
        }

      }, 350);

  } catch (error) {
    status.innerHTML =
      `<strong>Caméra indisponible.</strong> ${esc(errorText(error))}`;
  }

}

async function runOrganizer() {
  setAccent(COLORS.SIS);
  if (!auth.currentUser || auth.currentUser.isAnonymous) return renderOrganizerLogin();
  const token = await auth.currentUser.getIdTokenResult(true);
  if (token.claims.organizer !== true) {
    return renderOrganizerLogin(`Compte ${auth.currentUser.email || "Google"} connecté, mais pas autorisé comme organisateur.`);
  }
  renderOrganizerDashboard();
}

function renderOrganizerLogin(message = "") {
  stopOrganizerListeners();
  app.innerHTML = `
    <div class="shell">
      <div class="wrap narrow">
        <section class="hero">
          <div class="eyebrow">SPY PARTY // CONTROL ROOM</div>
          <h1>Interface organisateur</h1>
          <p class="muted">Accès sécurisé par compte Google autorisé.</p>
        </section>
        <section class="card">
          <button id="loginGoogle" class="button primary full">SE CONNECTER AVEC GOOGLE</button>
          ${message ? `<div class="notice error">${esc(message)}</div>` : ""}
          <p class="muted">Firebase Full Game Engine · Build 0.2</p>
        </section>
      </div>
    </div>
  `;

  document.getElementById("loginGoogle").onclick = async () => {
    renderLoading("Connexion Google…");
    try {
      if (auth.currentUser) await auth.signOut();
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await auth.signInWithPopup(provider);
      await runOrganizer();
    } catch (error) {
      renderOrganizerLogin(errorText(error));
    }
  };
}

function renderOrganizerMissionStatus(rows) {
  const box = document.getElementById("agencyMissionStatus");
  if (!box) return;
  const map = {};
  rows.forEach(row => {
    if (!map[row.agencyId]) map[row.agencyId] = {};
    map[row.agencyId][row.missionId] = row;
  });

  box.innerHTML = AGENCIES.map(agencyId => `
    <div class="agency-mission-column" style="--agency:${COLORS[agencyId]}">
      <h3>${agencyId}</h3>
      ${AGENCY_IDS.map(id => {
        const state = map[agencyId] && map[agencyId][id] ? map[agencyId][id] : {};
        return `<div class="agency-mission-line"><span>${id}</span><strong>${esc(statusLabel(state.status || "LOCKED"))}</strong><em>${esc(state.progressValue || "")}</em></div>`;
      }).join("")}
    </div>
  `).join("");
}


function settingField(label, id, value, type = "text", help = "") {
  return `
    <label class="setting-field">
      <span>${esc(label)}</span>
      <input class="input admin-input" id="${esc(id)}" type="${esc(type)}" value="${esc(value ?? "")}">
      ${help ? `<small>${esc(help)}</small>` : ""}
    </label>
  `;
}

function settingTextarea(label, id, value, help = "") {
  return `
    <label class="setting-field wide">
      <span>${esc(label)}</span>
      <textarea class="input admin-textarea" id="${esc(id)}">${esc(value ?? "")}</textarea>
      ${help ? `<small>${esc(help)}</small>` : ""}
    </label>
  `;
}

function settingSelect(label, id, value, options, help = "") {
  return `
    <label class="setting-field">
      <span>${esc(label)}</span>
      <select class="input admin-input" id="${esc(id)}">
        ${options.map(([v, text]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(text)}</option>`).join("")}
      </select>
      ${help ? `<small>${esc(help)}</small>` : ""}
    </label>
  `;
}

function settingCheckbox(label, id, checkedValue, help = "") {
  return `
    <label class="setting-check">
      <input type="checkbox" id="${esc(id)}" ${checkedValue ? "checked" : ""}>
      <span>${esc(label)}</span>
      ${help ? `<small>${esc(help)}</small>` : ""}
    </label>
  `;
}

function missionSpecificSettings(m) {
  const id = m.id;
  const parts = [];
  if (id === "M01") parts.push(settingField("Contacts requis", `mission-${id}-requiredContacts`, m.requiredContacts || 2, "number"));
  if (["M03", "M04", "M06", "M10", "M11"].includes(id)) parts.push(settingField("Lieu / QR", `mission-${id}-locationId`, m.locationId || ""));
  if (["M04", "M06", "M11"].includes(id)) parts.push(settingField("Réponse attendue", `mission-${id}-answer`, m.answer || ""));
  if (["M08", "M09"].includes(id)) {
    parts.push(settingCheckbox("Réseau de renseignements adaptatif", `mission-${id}-adaptiveIntel`, m.adaptiveIntel !== false, "Les cibles sont réparties automatiquement selon le nombre de joueurs et uniquement parmi des informations détenues dans la session."));
    parts.push(settingSelect("Indice joueur", `mission-${id}-hintMode`, m.hintMode || "LENGTH_INITIAL", [
      ["LENGTH_INITIAL", "Nombre de lettres + première lettre"],
      ["LENGTH", "Nombre de lettres uniquement"],
      ["INITIAL", "Première lettre uniquement"],
      ["NONE", "Aucun indice"]
    ]));
    parts.push(settingTextarea("Pool de renseignements", `mission-${id}-targetPool`, (m.targetPool || []).join("\n"), "1 par ligne ou séparés par virgules. Le moteur choisit automatiquement combien en utiliser selon la taille de la partie."));
    parts.push(settingField("Réponse de secours (adaptatif désactivé)", `mission-${id}-answer`, m.answer || ""));
  }
  if (["M04", "M06", "M11"].includes(id)) parts.push(settingField("Question affichée", `mission-${id}-answerPrompt`, m.answerPrompt || ""));
  if (id === "M05") parts.push(settingField("Route (séparée par >)", `mission-${id}-route`, (m.route || []).join(" > ")));
  if (id === "M10") {
    parts.push(settingField("Participants requis", `mission-${id}-requiredParticipants`, m.requiredParticipants || 3, "number"));
    parts.push(settingField("Fenêtre (secondes)", `mission-${id}-windowSeconds`, m.windowSeconds || 120, "number"));
  }
  if (id === "M11") parts.push(settingField(
    "Durée du compte à rebours (minutes)",
    `mission-${id}-durationMinutes`,
    m.durationMinutes ?? 15,
    "number",
    "Le compte à rebours démarre dès que Rendezvous est réussi. Une pause générale fige aussi ce chrono."
  ));
  if (["M06", "M11"].includes(id)) {
    parts.push(settingTextarea("Transmission affichée", `mission-${id}-transmission`, m.transmission || ""));
    parts.push(settingField("Aide au décodage", `mission-${id}-decoderHint`, m.decoderHint || ""));
    const r = m.intelReward || {};
    parts.push(settingField("Renseignement gagné · catégorie", `mission-${id}-intelCategory`, r.category || ""));
    parts.push(settingField("Renseignement gagné · valeur", `mission-${id}-intelValue`, r.value || ""));
    parts.push(settingField("Visibilité renseignement", `mission-${id}-intelVisibility`, r.visibility || (id === "M11" ? "AGENCY" : "AGENT")));
  }
  if (id === "M12") {
    const a = m.answers || {};
    parts.push(settingField("Checkmate · CIBLE", `mission-${id}-target`, a.target || ""));
    parts.push(settingField("Checkmate · LIEU", `mission-${id}-finalLocation`, a.location || ""));
    parts.push(settingField("Checkmate · HEURE", `mission-${id}-time`, a.time || ""));
    parts.push(settingField("Checkmate · CODE", `mission-${id}-code`, a.code || ""));
  }
  if (m.type === "QR_RACE") {
    parts.push(settingField("Durée de la course (minutes)", `mission-${id}-durationMinutes`, m.durationMinutes || 5, "number"));
    parts.push(settingField("Nombre de QR distincts requis", `mission-${id}-requiredScans`, m.requiredScans || 2, "number"));
    parts.push(settingField("QR autorisés (vide = tous)", `mission-${id}-allowedLocations`, (m.allowedLocations || []).join(", "), "text", "Ex. D01, D03, D06. Si l'ordre est imposé, cette liste définit aussi le parcours."));
    parts.push(settingCheckbox("Imposer l'ordre des QR", `mission-${id}-ordered`, m.ordered === true));
  }
  if (m.type === "INFILTRATION") {
    parts.push(settingSelect("Renseignement volé", `mission-${id}-rewardMode`, m.rewardMode || "APPROACH_PHRASE", [
      ["APPROACH_PHRASE", "Phrase d'approche"],
      ["CONFIRMATION_PHRASE", "Phrase de confirmation"],
      ["GESTURE", "Geste de reconnaissance"],
      ["RANDOM_PROTOCOL", "Un élément aléatoire du protocole"]
    ], "Le renseignement provient de l'agence de la cible compromise."));
    parts.push(settingCheckbox("Une même cible ne rapporte qu'une fois par agence", `mission-${id}-uniqueTargetPerAgency`, m.uniqueTargetPerAgency !== false));
  }
  return parts.join("");
}

function renderOrganizerSettingsStudio() {
  const box = document.getElementById("settingsStudio");
  if (!box) return;
  if (!organizerSettings) {
    box.innerHTML = `<p class="muted">Chargement du paramétrage…</p>`;
    return;
  }

  const cfg = organizerSettings.config || {};
  const agencies = organizerSettings.agencies || [];
  const missions = organizerSettings.missions || [];
  const locations = organizerSettings.locations || [];

  box.innerHTML = `
    <div class="settings-tabs">
      <button class="button settings-tab active" data-settings-tab="general">GÉNÉRAL</button>
      <button class="button settings-tab" data-settings-tab="agencies">AGENCES</button>
      <button class="button settings-tab" data-settings-tab="missions">MISSIONS</button>
      <button class="button settings-tab" data-settings-tab="locations">LIEUX</button>
    </div>

    <div class="settings-panel" data-settings-panel="general">
      <div class="settings-grid">
        ${settingField("Nom du jeu", "cfg-productName", cfg.productName || "Spy Party")}
        ${settingField("Époque / sous-titre", "cfg-era", cfg.era || "1964")}
        ${settingField("Minimum joueurs", "cfg-minPlayers", cfg.minPlayers || 12, "number")}
        ${settingField("Maximum joueurs", "cfg-maxPlayers", cfg.maxPlayers || 120, "number")}
        ${settingField("Logo général · URL", "cfg-gameLogoUrl", cfg.gameLogoUrl || "")}
        ${settingField("Fond général · URL", "cfg-homeBackgroundUrl", cfg.homeBackgroundUrl || "")}
        ${settingField("Image mission par défaut · URL", "cfg-defaultMissionImageUrl", cfg.defaultMissionImageUrl || "")}
      </div>
      <div class="admin-subsection">
        <h3>Notifications automatiques</h3>
        <div class="notification-settings-grid">
          ${settingCheckbox("Annoncer les missions réussies", "cfg-notifyMissionComplete", cfg.notifyMissionComplete !== false)}
          ${settingCheckbox("Annoncer les missions abandonnées", "cfg-notifyMissionAbandon", cfg.notifyMissionAbandon !== false)}
          ${settingCheckbox("Annoncer les missions échouées", "cfg-notifyMissionFail", cfg.notifyMissionFail !== false)}
          ${settingCheckbox("Alerter lors d'une infiltration", "cfg-notifyInfiltration", cfg.notifyInfiltration !== false)}
          ${settingCheckbox("Afficher le code de l'agent", "cfg-notifyShowAgentCode", cfg.notifyShowAgentCode !== false)}
          ${settingCheckbox("Afficher les points", "cfg-notifyShowPoints", cfg.notifyShowPoints !== false)}
          ${settingCheckbox("Révéler l'agent compromis", "cfg-notifyRevealCompromisedAgent", cfg.notifyRevealCompromisedAgent === true)}
        </div>
      </div>
      <button class="button primary" data-save-config>ENREGISTRER LE GÉNÉRAL</button>
      <p class="muted admin-help">Le parcours joueur fonctionne en mode séquentiel : une seule mission personnelle est active à la fois.</p>
    </div>

    <div class="settings-panel" data-settings-panel="agencies" hidden>
      <p class="muted admin-help">Les phrases et gestes sont copiés dans les terminaux lors de la création d'une partie. L'option ci-dessous permet aussi de les pousser dans la session actuellement active.</p>
      ${agencies.map(a => `
        <details class="admin-editor" open>
          <summary><strong style="color:${esc(a.color)}">${esc(a.id)}</strong> · ${esc(a.name)}</summary>
          <div class="settings-grid">
            ${settingField("Nom affiché", `agency-${a.id}-name`, a.name)}
            ${settingField("Couleur", `agency-${a.id}-color`, a.color, "color")}
            ${settingField("Logo · URL", `agency-${a.id}-logo`, a.logoUrl || "")}
            ${settingField("Fond d'agence · URL", `agency-${a.id}-background`, a.backgroundUrl || "")}
            ${settingTextarea("Phrase d'approche", `agency-${a.id}-approach`, a.approachPhrase)}
            ${settingTextarea("Phrase de confirmation", `agency-${a.id}-confirmation`, a.confirmationPhrase)}
            ${settingTextarea("Geste de reconnaissance", `agency-${a.id}-gesture`, a.gesture)}
          </div>
          <label class="admin-check"><input type="checkbox" id="agency-${a.id}-apply" checked> Appliquer aussi à la session active</label>
          <button class="button primary" data-save-agency="${esc(a.id)}">ENREGISTRER ${esc(a.id)}</button>
        </details>
      `).join("")}
    </div>

    <div class="settings-panel" data-settings-panel="missions" hidden>
      <div class="notice compact">Les changements de mission sont utilisés par le moteur Firebase dès l'enregistrement. Évite de modifier les règles d'une mission déjà en cours pendant une vraie partie.</div>
      ${missions.map(m => `
        <details class="admin-editor">
          <summary>
            <strong>${esc(m.id)} · ${esc(m.name)}</strong>
            <span class="badge">${esc(m.scope)}</span>
            <span class="badge">${esc(m.type)}</span>
          </summary>
          <div class="settings-grid">
            ${settingField("Nom", `mission-${m.id}-name`, m.name)}
            ${settingField("Icône", `mission-${m.id}-icon`, m.icon || "◆")}
            ${settingField("Image · URL", `mission-${m.id}-image`, m.imageUrl || "")}
            ${settingField("Points joueur", `mission-${m.id}-pointsAgent`, m.pointsAgent || 0, "number")}
            ${settingField(m.id === "M14" ? "Points à voler à l'agence cible" : "Points agence", `mission-${m.id}-pointsAgency`, m.pointsAgency || 0, "number")}
            ${m.scope === "PERSONAL" ? settingField("Ordre du parcours", `mission-${m.id}-sequenceOrder`, m.sequenceOrder || 999, "number", "1 = première mission. Les missions désactivées sont sautées automatiquement.") : ""}
            ${settingTextarea("Instruction joueur", `mission-${m.id}-instruction`, m.instruction || "")}
            ${missionSpecificSettings(m)}
          </div>
          <label class="admin-check"><input type="checkbox" id="mission-${m.id}-enabled" ${m.enabled !== false ? "checked" : ""}> Mission active</label>
          <button class="button primary" data-save-mission="${esc(m.id)}">ENREGISTRER ${esc(m.id)}</button>
        </details>
      `).join("")}
    </div>

    <div class="settings-panel" data-settings-panel="locations" hidden>
      ${locations.map(l => `
        <details class="admin-editor">
          <summary><strong>${esc(l.id)} · ${esc(l.name)}</strong></summary>
          <div class="settings-grid">
            ${settingField("Nom", `location-${l.id}-name`, l.name)}
            ${settingField("URL image", `location-${l.id}-image`, l.imageUrl || "")}
            ${settingTextarea("Notes organisateur", `location-${l.id}-notes`, l.notes || "")}
          </div>
          <label class="admin-check"><input type="checkbox" id="location-${l.id}-enabled" ${l.enabled !== false ? "checked" : ""}> Point actif</label>
          <button class="button primary" data-save-location="${esc(l.id)}">ENREGISTRER ${esc(l.id)}</button>
        </details>
      `).join("")}
    </div>
  `;

  box.querySelectorAll("[data-settings-tab]").forEach(btn => {
    btn.onclick = () => {
      const tab = btn.dataset.settingsTab;
      box.querySelectorAll("[data-settings-tab]").forEach(b => b.classList.toggle("active", b === btn));
      box.querySelectorAll("[data-settings-panel]").forEach(panel => {
        panel.hidden = panel.dataset.settingsPanel !== tab;
      });
    };
  });

  const value = id => {
    const el = document.getElementById(id);
    return el ? el.value : "";
  };
  const checked = id => {
    const el = document.getElementById(id);
    return Boolean(el && el.checked);
  };
  const message = (text, type = "success") => {
    const el = document.getElementById("settingsMessage");
    if (el) el.innerHTML = `<div class="notice ${esc(type)}">${esc(text)}</div>`;
  };

  const saveConfig = box.querySelector("[data-save-config]");
  if (saveConfig) saveConfig.onclick = async () => {
    saveConfig.disabled = true;
    try {
      const nextConfig = {
        productName: value("cfg-productName"),
        era: value("cfg-era"),
        minPlayers: Number(value("cfg-minPlayers")),
        maxPlayers: Number(value("cfg-maxPlayers")),
        gameLogoUrl: value("cfg-gameLogoUrl"),
        homeBackgroundUrl: value("cfg-homeBackgroundUrl"),
        defaultMissionImageUrl: value("cfg-defaultMissionImageUrl"),
        notifyMissionComplete: checked("cfg-notifyMissionComplete"),
        notifyMissionAbandon: checked("cfg-notifyMissionAbandon"),
        notifyMissionFail: checked("cfg-notifyMissionFail"),
        notifyInfiltration: checked("cfg-notifyInfiltration"),
        notifyShowAgentCode: checked("cfg-notifyShowAgentCode"),
        notifyShowPoints: checked("cfg-notifyShowPoints"),
        notifyRevealCompromisedAgent: checked("cfg-notifyRevealCompromisedAgent")
      };
      await call("saveAppSettings")(nextConfig);
      organizerSettings.config = { ...organizerSettings.config, ...nextConfig };
      const countInput = document.getElementById("count");
      if (countInput) {
        countInput.min = nextConfig.minPlayers;
        countInput.max = nextConfig.maxPlayers;
      }
      message("Paramètres généraux enregistrés.");
    } catch (error) { message(errorText(error), "error"); }
    finally { saveConfig.disabled = false; }
  };

  box.querySelectorAll("[data-save-agency]").forEach(btn => {
    btn.onclick = async () => {
      const id = btn.dataset.saveAgency;
      btn.disabled = true;
      try {
        await call("saveAgencySettings")({
          id,
          name: value(`agency-${id}-name`),
          color: value(`agency-${id}-color`),
          logoUrl: value(`agency-${id}-logo`),
          backgroundUrl: value(`agency-${id}-background`),
          approachPhrase: value(`agency-${id}-approach`),
          confirmationPhrase: value(`agency-${id}-confirmation`),
          gesture: value(`agency-${id}-gesture`),
          applyToActiveSession: checked(`agency-${id}-apply`)
        });
        message(`${id} enregistré.`);
      } catch (error) { message(errorText(error), "error"); }
      finally { btn.disabled = false; }
    };
  });

  box.querySelectorAll("[data-save-location]").forEach(btn => {
    btn.onclick = async () => {
      const id = btn.dataset.saveLocation;
      btn.disabled = true;
      try {
        await call("saveLocationSettings")({
          id,
          name: value(`location-${id}-name`),
          imageUrl: value(`location-${id}-image`),
          notes: value(`location-${id}-notes`),
          enabled: checked(`location-${id}-enabled`)
        });
        message(`${id} enregistré.`);
      } catch (error) { message(errorText(error), "error"); }
      finally { btn.disabled = false; }
    };
  });

  box.querySelectorAll("[data-save-mission]").forEach(btn => {
    btn.onclick = async () => {
      const id = btn.dataset.saveMission;
      btn.disabled = true;
      try {
        const payload = {
          id,
          name: value(`mission-${id}-name`),
          icon: value(`mission-${id}-icon`),
          imageUrl: value(`mission-${id}-image`),
          instruction: value(`mission-${id}-instruction`),
          pointsAgent: Number(value(`mission-${id}-pointsAgent`) || 0),
          pointsAgency: Number(value(`mission-${id}-pointsAgency`) || 0),
          sequenceOrder: Number(value(`mission-${id}-sequenceOrder`) || 999),
          enabled: checked(`mission-${id}-enabled`)
        };
        if (id === "M01") payload.requiredContacts = Number(value(`mission-${id}-requiredContacts`) || 2);
        if (["M03", "M04", "M06", "M10", "M11"].includes(id)) payload.locationId = value(`mission-${id}-locationId`);
        if (["M04", "M06", "M08", "M09", "M11"].includes(id)) payload.answer = value(`mission-${id}-answer`);
        if (["M08", "M09"].includes(id)) {
          payload.adaptiveIntel = checked(`mission-${id}-adaptiveIntel`);
          payload.hintMode = value(`mission-${id}-hintMode`);
          payload.targetPool = value(`mission-${id}-targetPool`);
        }
        if (["M04", "M06", "M11"].includes(id)) payload.answerPrompt = value(`mission-${id}-answerPrompt`);
        if (id === "M05") payload.route = value(`mission-${id}-route`);
        if (id === "M10") {
          payload.requiredParticipants = Number(value(`mission-${id}-requiredParticipants`) || 3);
          payload.windowSeconds = Number(value(`mission-${id}-windowSeconds`) || 120);
        }
        if (id === "M11") payload.durationMinutes = Number(value(`mission-${id}-durationMinutes`) || 15);
        const missionRow = organizerSettings.missions.find(row => row.id === id) || {};
        if (missionRow.type === "QR_RACE") {
          payload.durationMinutes = Number(value(`mission-${id}-durationMinutes`) || 5);
          payload.requiredScans = Number(value(`mission-${id}-requiredScans`) || 2);
          payload.allowedLocations = value(`mission-${id}-allowedLocations`);
          payload.ordered = checked(`mission-${id}-ordered`);
        }
        if (missionRow.type === "INFILTRATION") {
          payload.rewardMode = value(`mission-${id}-rewardMode`);
          payload.uniqueTargetPerAgency = checked(`mission-${id}-uniqueTargetPerAgency`);
        }
        if (["M06", "M11"].includes(id)) {
          payload.transmission = value(`mission-${id}-transmission`);
          payload.decoderHint = value(`mission-${id}-decoderHint`);
          payload.intelReward = {
            category: value(`mission-${id}-intelCategory`),
            value: value(`mission-${id}-intelValue`),
            visibility: value(`mission-${id}-intelVisibility`)
          };
        }
        if (id === "M12") {
          payload.answers = {
            target: value(`mission-${id}-target`),
            location: value(`mission-${id}-finalLocation`),
            time: value(`mission-${id}-time`),
            code: value(`mission-${id}-code`)
          };
        }

        const response = await call("saveMissionSettings")(payload);
        if (response.data && response.data.mission) {
          organizerSettings.missions = organizerSettings.missions.map(row => row.id === id ? response.data.mission : row);
          applyMissionMeta({ [id]: response.data.mission });
        }
        message(`${id} enregistré et publié.`);
      } catch (error) { message(errorText(error), "error"); }
      finally { btn.disabled = false; }
    };
  });
}

async function loadOrganizerSettings() {
  const box = document.getElementById("settingsStudio");
  if (box) box.innerHTML = `<p class="muted">Chargement du paramétrage…</p>`;
  try {
    const response = await call("getOrganizerSettings")({});
    organizerSettings = response.data;
    const countInput = document.getElementById("count");
    if (countInput && organizerSettings.config) {
      countInput.min = Number(organizerSettings.config.minPlayers || 12);
      countInput.max = Number(organizerSettings.config.maxPlayers || 120);
    }
    const missionMap = {};
    (organizerSettings.missions || []).forEach(row => { missionMap[row.id] = row; });
    applyMissionMeta(missionMap);
    renderOrganizerSettingsStudio();
  } catch (error) {
    if (box) box.innerHTML = `<div class="notice error">${esc(errorText(error))}</div>`;
  }
}

async function refreshOrganizerIntelNetwork() {
  const box = document.getElementById("intelNetworkStatus");
  if (!box || !auth.currentUser || auth.currentUser.isAnonymous) return;
  try {
    const response = await call("getIntelNetworkStatus")({});
    const data = response.data || {};
    const missions = data.missions || {};
    const rows = ["M08", "M09"].map(id => missions[id]).filter(Boolean);
    if (!rows.length) {
      box.innerHTML = `<p class="muted">Cette session ne possède pas encore de réseau adaptatif. Créez une nouvelle partie après installation du BUILD 0.7.</p>`;
      return;
    }
    box.innerHTML = `
      <div class="intel-network-summary">
        <div class="badges">
          <span class="badge">${Number(data.playerCount || 0)} joueurs</span>
          <span class="badge success">MISSIONS JOUABLES ✓</span>
        </div>
        ${rows.map(row => `
          <div class="intel-network-row">
            <strong>${esc(row.missionId)} · ${esc(row.missionName || "")}</strong>
            <span>${Number(row.targetCount || 0)} renseignements différents</span>
            <span>${Number(row.minHolders || 0)}–${Number(row.maxHolders || 0)} porteurs par renseignement</span>
            <span>max. ${Number(row.maxSeekers || 0)} chercheurs sur une même valeur</span>
          </div>
          ${Array.isArray(row.targets) && row.targets.length ? `
            <details class="intel-network-details">
              <summary>Voir la répartition organisateur</summary>
              <div class="intel-network-targets">
                ${row.targets.map(target => `
                  <div class="intel-network-target">
                    <strong>${esc(target.value || "")}</strong>
                    <span>Porteurs : ${(target.holders || []).map(h => esc(h.agentCode || "?")).join(" · ") || "—"}</span>
                    <span>Chercheurs : ${(target.seekers || []).length}</span>
                  </div>
                `).join("")}
              </div>
            </details>
          ` : ""}
        `).join("")}
        <p class="muted compact-text">Le moteur garantit qu'un joueur ne recherche jamais son propre renseignement. Porteurs et chercheurs sont répartis automatiquement selon la taille de la partie.</p>
      </div>
    `;
  } catch (error) {
    box.innerHTML = `<div class="notice error">${esc(errorText(error))}</div>`;
  }
}

function renderOrganizerDashboard() {
  stopOrganizerListeners();
  app.innerHTML = `
    <div class="shell">
      <div class="wrap">
        <header class="org-top hero">
          <div>
            <div class="eyebrow">SPY PARTY // FIREBASE CONTROL ROOM</div>
            <h1>Interface organisateur</h1>
            <div id="sessionBadges" class="badges"></div>
          </div>
          <div class="org-actions">
            <button id="logout" class="button">Verrouiller</button>
          </div>
        </header>

        <div class="grid two">
          <section class="card">
            <div class="eyebrow">Nouvelle partie</div>
            <h2>Paramétrer la session</h2>
            <p class="muted">Effectif prévu : 12 à 120 joueurs. Choisissez ci-dessous le mode de la nouvelle partie. En mode de test, la capacité maximale est distincte de cette prévision.</p>
            <input id="count" class="input" type="number" min="12" max="120" value="40">
            <div id="randomRouteSettings08" style="margin-top:12px">
              <label for="randomMissionCount08" class="muted" style="display:block;margin-bottom:6px">M01 + 9 missions personnelles</label>
              <input id="randomMissionCount08"
                class="input"
                type="number"
                min="9"
                max="9"
                value="9"
                disabled>
              <p class="muted" style="margin:6px 0 0">M01 reste toujours la première mission. Les missions personnelles sont réparties par étape pour disperser les agents. Les missions collectives restent hors du tirage. Le dossier personnel se termine par « Dossier personnel clos. Votre agence a encore besoin de vous. »</p>
            </div>
            <div id="preview">${distributionHtml({ SIS: 10, CIA: 10, KGB: 10, SDECE: 10 })}</div>
            <div id="newSessionControls"></div>
            <button id="create" class="button primary full" disabled>Créer une nouvelle partie</button>
          </section>

          <section class="card">
            <div class="eyebrow">Session active</div>
            <h2>État de la partie</h2>
            <div id="sessionState" class="muted">Aucune session.</div>
            <div class="session-controls">
              <button id="start" class="button primary" disabled>Lancer le top départ</button>
              <button id="pause" class="button" hidden>⏸ Pause</button>
              <button id="resume" class="button primary" hidden>▶ Reprendre</button>
              <button id="stop" class="button danger" hidden>■ Stop / Terminer</button>
            </div>
          </section>
        </div>

        <section class="card">
          <div class="eyebrow">Résultats live</div>
          <h2>Rapport de force</h2>
          <div id="scores">${scoresHtml({})}</div>
        </section>

        <section class="card">
          <div class="eyebrow">Progression collective</div>
          <h2>Missions d'agence</h2>
          <div id="agencyMissionStatus" class="agency-mission-grid"></div>
        </section>

        <section class="card">
          <div class="eyebrow">Réseau de renseignements</div>
          <h2>Équilibrage automatique</h2>
          <div id="intelNetworkStatus" class="intel-network-status"><p class="muted">Créez une session pour générer le réseau.</p></div>
        </section>

        <section class="card">
          <div class="eyebrow">Préparation matérielle</div>
          <h2>Agents enregistrés</h2>
          <div id="cards" class="cards-list">Aucune session.</div>
        </section>

        <section class="card transmission-center-card">
          <div class="eyebrow">Centre de transmissions</div>
          <h2>Envoyer un message aux agents</h2>
          <p class="muted">Le message apparaît immédiatement dans le terminal des destinataires. Les messages URGENT déclenchent un bandeau prioritaire.</p>
          <div class="settings-grid">
            <label class="setting-field">
              <span>Destinataires</span>
              <select id="orgMsgAudience" class="input">
                <option value="ALL">Tout le monde</option>
                <option value="AGENCY">Une agence</option>
                <option value="PLAYER">Un agent précis</option>
              </select>
            </label>
            <label class="setting-field" id="orgMsgAgencyWrap" hidden>
              <span>Agence</span>
              <select id="orgMsgAgency" class="input">
                ${AGENCIES.map(id => `<option value="${esc(id)}">${esc(id)}</option>`).join("")}
              </select>
            </label>
            <label class="setting-field" id="orgMsgAgentWrap" hidden>
              <span>Code agent</span>
              <input id="orgMsgAgent" class="input" placeholder="007 / C01 / K01 / OSS117">
            </label>
            <label class="setting-field">
              <span>Priorité</span>
              <select id="orgMsgPriority" class="input">
                <option value="INFO">Info</option>
                <option value="IMPORTANT">Important</option>
                <option value="URGENT">Urgent</option>
              </select>
            </label>
            <label class="setting-field">
              <span>Titre</span>
              <input id="orgMsgTitle" class="input" value="TRANSMISSION DU CENTRE">
            </label>
          </div>
          <label class="setting-field">
            <span>Message</span>
            <textarea id="orgMsgText" class="input admin-textarea" rows="4" placeholder="Votre message aux agents…"></textarea>
          </label>
          <button id="sendOrgMessage" class="button primary">ENVOYER LA TRANSMISSION</button>
          <div id="orgMsgResult"></div>
        </section>

        <section class="card admin-studio-card">
          <div class="eyebrow">Configuration MASTER</div>
          <h2>Studio de paramétrage</h2>
          <p class="muted">Modifiez les règles, contenus et protocoles sans toucher au code.</p>
          <div id="settingsStudio"><p class="muted">Chargement du paramétrage…</p></div>
          <div id="settingsMessage"></div>
        </section>

        <section id="orgMessage"></section>
      </div>
    </div>
  `;

  const departureOrganizer = SpyDepartures.mountOrganizer({
    host: document.getElementById("cards").parentElement.parentElement,
    call, getSessionId: () => currentOrgSessionId, errorText
  });
  organizerUnsubs.push(() => departureOrganizer?.dispose());

  const qrOrganizer = SpyQrOrganizer.mount({
    host: document.getElementById("cards").parentElement.parentElement,
    call,
    getIdentity: () => ({ projectId: firebaseApp.options.projectId, uid: auth.currentUser?.uid || null })
  });
  organizerUnsubs.push(() => qrOrganizer?.dispose());
  const scoreAudit = SpyScoreAudit.mount({
    host: document.getElementById("cards").parentElement.parentElement,
    call, getSessionId: () => currentOrgSessionId,
    getIdentity: () => ({ projectId: firebaseApp.options.projectId, uid: auth.currentUser?.uid || null })
  });
  organizerUnsubs.push(() => scoreAudit?.dispose());
  const collectedInfoOrganizer = SpyCollectedInfo.mountOrganizer({
    host: document.getElementById("cards").parentElement.parentElement, call,
    getContext: () => ({ uid: auth.currentUser?.uid, sessionId: currentOrgSessionId })
  });
  organizerUnsubs.push(() => collectedInfoOrganizer?.dispose());

  document.getElementById("logout").onclick = async () => {
    stopOrganizerListeners();
    await auth.signOut();
    renderOrganizerLogin();
  };

  const countInput = document.getElementById("count");
  countInput.oninput = () => {
    const count = Number(countInput.value || 0);
    const base = Math.floor(count / 4);
    const remainder = count % 4;
    const distribution = {};
    AGENCIES.forEach((id, index) => distribution[id] = base + (index < remainder ? 1 : 0));
    document.getElementById("preview").innerHTML = distributionHtml(distribution);
  };

  const sessionCreationPanel = SpySessionCreation.mount({
    host: document.getElementById("newSessionControls"),
    createButton: document.getElementById("create"), countInput,
    routeInput: document.getElementById("randomMissionCount08"), call,
    getIdentity: () => ({ projectId: firebaseApp.options.projectId, uid: auth.currentUser?.uid || null }),
    onCreated: async () => {
      window.__SPY_ORG_ROUTE_PLAN_08 = null;
      await refreshOrganizerIntelNetwork();
    }
  });
  organizerUnsubs.push(() => sessionCreationPanel?.dispose());

  async function sessionAction(name, message) {
    try {
      const actionResponse = await call(name)({});
      const warning = name === "resumeSession" ? SpyDepartures.resumeWarning(actionResponse.data) : "";
      document.getElementById("orgMessage").innerHTML = `<div class="notice success">${esc(warning || message)}</div>`;
    } catch (error) {
      document.getElementById("orgMessage").innerHTML = `<div class="notice error">${esc(errorText(error))}</div>`;
    }
  }

  document.getElementById("start").onclick = () => {
    if (confirm("Lancer le top départ maintenant ?")) sessionAction("startSession", "Partie lancée.");
  };
  document.getElementById("pause").onclick = () => {
    if (confirm("Mettre la partie en pause ?")) sessionAction("pauseSession", "Partie mise en pause.");
  };
  document.getElementById("resume").onclick = () => sessionAction("resumeSession", "Partie reprise.");
  document.getElementById("stop").onclick = () => {
    if (confirm("Terminer définitivement cette partie ?\n\nLes scores seront figés et les validations bloquées.")) {
      sessionAction("stopSession", "Partie terminée.");
    }
  };

  const orgMsgAudience = document.getElementById("orgMsgAudience");
  const orgMsgAgencyWrap = document.getElementById("orgMsgAgencyWrap");
  const orgMsgAgentWrap = document.getElementById("orgMsgAgentWrap");
  const updateMessageTargetFields = () => {
    const mode = orgMsgAudience.value;
    orgMsgAgencyWrap.hidden = mode !== "AGENCY";
    orgMsgAgentWrap.hidden = mode !== "PLAYER";
  };
  orgMsgAudience.onchange = updateMessageTargetFields;
  updateMessageTargetFields();

  document.getElementById("sendOrgMessage").onclick = async () => {
    const button = document.getElementById("sendOrgMessage");
    const resultBox = document.getElementById("orgMsgResult");
    const message = String(document.getElementById("orgMsgText").value || "").trim();
    if (!message) {
      resultBox.innerHTML = `<div class="notice error">Écrivez un message avant l'envoi.</div>`;
      return;
    }
    button.disabled = true;
    try {
      const result = await call("sendOrganizerNotification")({
        sessionId: currentOrgSessionId || "",
        audience: orgMsgAudience.value,
        agencyId: document.getElementById("orgMsgAgency").value,
        agentCode: document.getElementById("orgMsgAgent").value,
        priority: document.getElementById("orgMsgPriority").value,
        title: document.getElementById("orgMsgTitle").value,
        message
      });
      resultBox.innerHTML = `<div class="notice success">${esc(result.data.message || "Transmission envoyée.")}</div>`;
      document.getElementById("orgMsgText").value = "";
    } catch (error) {
      resultBox.innerHTML = `<div class="notice error">${esc(errorText(error))}</div>`;
    } finally {
      button.disabled = false;
    }
  };

  window.SpyRecovery?.mountOrganizer({ call, getSessionId: () => currentOrgSessionId });

  window.SpyClassicV3?.organizer({host:app.querySelector(".wrap"),call,getSessionId:()=>currentOrgSessionId,errorText});
  const orgFeedback=document.getElementById("orgMessage");document.getElementById("sessionState")?.parentElement.append(orgFeedback);
  loadOrganizerSettings();

  const runtimeUnsub = db.collection("runtime").doc("active").onSnapshot(snap => {
    if (!snap.exists) {
      currentOrgSessionId = null;
      sessionCreationPanel?.observeRuntime(null);
      departureOrganizer?.contextChanged();
      scoreAudit?.contextChanged();
      collectedInfoOrganizer?.contextChanged();
      document.getElementById("sessionBadges").innerHTML = `<span class="badge">Aucune session</span>`;
      return;
    }
    const runtime = snap.data();
    sessionCreationPanel?.observeRuntime(runtime);
    const status = runtime.status || "READY";
    document.getElementById("sessionBadges").innerHTML = `
      <span class="badge ${statusClass(status)}">${esc(statusLabel(status))}</span>
      <span class="badge">${Number(runtime.playerCount || 0)} joueurs</span>
      <span class="badge">${esc(runtime.sessionId)}</span>
      <span class="badge" id="orgTimer">00:00</span>
    `;

    document.getElementById("start").hidden = status !== "READY";
    document.getElementById("start").disabled = status !== "READY";
    document.getElementById("pause").hidden = status !== "RUNNING";
    document.getElementById("resume").hidden = status !== "PAUSED";
    document.getElementById("stop").hidden = !["READY", "RUNNING", "PAUSED"].includes(status);
    document.getElementById("sessionState").innerHTML = `${distributionHtml(runtime.distribution)}<p class="muted">Session : <strong>${esc(runtime.sessionId)}</strong></p><p><strong>État : ${esc(statusLabel(status))}</strong></p>`;
    attachOrganizerSession(runtime.sessionId);
    departureOrganizer?.contextChanged();
    scoreAudit?.contextChanged();
      collectedInfoOrganizer?.contextChanged();
  });

  organizerUnsubs.push(runtimeUnsub);
}

let currentOrgSessionId = null;
let currentOrgSessionUnsubs = [];


async function refreshOrganizerAgentTestData(
  sessionId
) {

  const box =
    document.getElementById("cards");

  if (!box || !sessionId) {
    return;
  }

  try {

    const response =
      await call(
        "getOrganizerAgentTestData"
      )({
        sessionId
      });

    const agents =
      Array.isArray(
        response.data &&
        response.data.agents
      )
        ? response.data.agents
        : [];

    if (!agents.length) {
      box.innerHTML =
        '<p class="muted">Aucun agent dans cette session.</p>';
      return;
    }

    const rows =
      agents.map(row => {

        const activeMission =
          Array.isArray(
            row.activeMissionIds
          ) &&
          row.activeMissionIds.length
            ? row.activeMissionIds.join(", ")
            : "—";

        return `
          <tr>
            <td>
              <strong
                style="color:${
                  COLORS[row.agencyId] ||
                  "#fff"
                }"
              >
                ${esc(row.agencyId)}
              </strong>
            </td>

            <td>
              <strong>
                ${esc(
                  displayAgentCode(
                    row.agencyId,
                    row.agentCode
                  )
                )}
              </strong>
            </td>

            <td>
              ${
                row.connected
                  ? '<span class="badge live">CARTE ACTIVÉE</span>'
                  : '<span class="badge">EN ATTENTE D’ACTIVATION</span>'
              }
            </td>

            <td>
              ${esc(
                row.confidentialIntel ||
                "—"
              )}
            </td>

            <td>
              ${esc(
                row.heldCourierPassword ||
                "—"
              )}
            </td>

            <td>
              <strong>
                ${esc(
                  row.expectedCourierPassword ||
                  "—"
                )}
              </strong>
            </td>

            <td>
              ${esc(
                row.heldOperationCode ||
                "—"
              )}
            </td>

            <td>
              <strong>
                ${esc(
                  row.expectedOperationCode ||
                  "—"
                )}
              </strong>
            </td>

            <td>
              ${esc(activeMission)}
            </td>
          </tr>
        `;
      }).join("");

    box.innerHTML = `
      <div
        class="notice compact"
        style="margin-bottom:12px"
      >
        <strong>OUTILS DE TEST ORGANISATEUR</strong><br>
        « Détenu » = renseignement possédé par l'agent.<br>
        « Réponse M08/M09 » = valeur attendue pour valider sa mission.
      </div>

      <div style="overflow-x:auto;width:100%">
        <table
          style="
            width:100%;
            border-collapse:collapse;
            min-width:1100px;
            font-size:12px;
          "
        >
          <thead>
            <tr>
              <th style="text-align:left;padding:8px">Agence</th>
              <th style="text-align:left;padding:8px">Agent</th>
              <th style="text-align:left;padding:8px">Connexion</th>
              <th style="text-align:left;padding:8px">Info confidentielle</th>
              <th style="text-align:left;padding:8px">Mot de passe détenu</th>
              <th style="text-align:left;padding:8px">Réponse M08</th>
              <th style="text-align:left;padding:8px">Opération détenue</th>
              <th style="text-align:left;padding:8px">Réponse M09</th>
              <th style="text-align:left;padding:8px">Mission active</th>
            </tr>
          </thead>

          <tbody>
            ${rows}
          </tbody>
        </table>
      </div>
    `;

  } catch (error) {

    console.error(
      "Agent test data",
      error
    );

    box.innerHTML = `
      <div class="notice error">
        Impossible de charger les données de test :
        ${esc(errorText(error))}
      </div>
    `;
  }
}


function attachOrganizerSession(sessionId) {
  if (currentOrgSessionId === sessionId) return;
  currentOrgSessionUnsubs.forEach(fn => { try { fn(); } catch (_) {} });
  currentOrgSessionUnsubs = [];
  currentOrgSessionId = sessionId;
  refreshOrganizerIntelNetwork();

  const scoreMap = {};
  currentOrgSessionUnsubs.push(
    db.collection("sessions").doc(sessionId).collection("scores").onSnapshot(snap => {
      snap.forEach(doc => scoreMap[doc.id] = doc.data());
      const box = document.getElementById("scores");
      if (box) box.innerHTML = scoresHtml(scoreMap);
    })
  );

  currentOrgSessionUnsubs.push(
    db.collection("sessions").doc(sessionId).collection("players").onSnapshot(() => {
      refreshOrganizerAgentTestData(
        sessionId
      );
    })
  );

  currentOrgSessionUnsubs.push(
    db.collection("sessions").doc(sessionId).collection("agencyMissions").onSnapshot(snap => {
      const rows = [];
      snap.forEach(doc => rows.push(doc.data()));
      renderOrganizerMissionStatus(rows);
    })
  );

  currentOrgSessionUnsubs.push(
    db.collection("sessions").doc(sessionId).onSnapshot(snap => {
      if (!snap.exists) return;
      const session = snap.data();
      if (organizerTimer) clearInterval(organizerTimer);
      const tick = () => {
        const timer = document.getElementById("orgTimer");
        if (timer) timer.textContent = formatDuration(elapsedMs(session));
      };
      tick();
      organizerTimer = setInterval(tick, 1000);
    })
  );

  organizerUnsubs.push(...currentOrgSessionUnsubs);
}

async function runPlayer() {
  stopPlayerListeners();
  if (locationQrEntry.error) { renderPlayerError(locationQrEntry.error); return; }
  await signInPlayer();

  let storedToken = localStorage.getItem("SPY_AGENT_TOKEN") || "";
  let storedSessionId = localStorage.getItem("SPY_SESSION_ID") || "";
  let storedPlayerId = localStorage.getItem("SPY_PLAYER_ID") || "";
  let token = tokenFromUrl || storedToken || "";

  // ------------------------------------------------------------
  // FIX : ancienne identité provenant d'une session terminée
  // ------------------------------------------------------------
  //
  // Si un nouveau QR agent est ouvert alors que ce navigateur
  // conserve encore un agent d'une ancienne partie, il ne faut
  // surtout pas interpréter ce QR comme une infiltration.
  //
  // On compare donc la session mémorisée à runtime/active.
  //
  if (
    tokenFromUrl &&
    storedToken &&
    tokenFromUrl !== storedToken &&
    storedSessionId
  ) {
    try {

      const runtimeSnap =
        await db
          .collection("runtime")
          .doc("active")
          .get();

      const runtimeSessionId =
        runtimeSnap.exists
          ? String(
              runtimeSnap.data().sessionId || ""
            )
          : "";

      if (
        runtimeSessionId &&
        runtimeSessionId !== storedSessionId
      ) {

        console.info(
          "[Spy Party] Ancienne session détectée :",
          storedSessionId,
          "→ session actuelle :",
          runtimeSessionId
        );

        localStorage.removeItem(
          "SPY_AGENT_TOKEN"
        );

        localStorage.removeItem(
          "SPY_SESSION_ID"
        );

        localStorage.removeItem(
          "SPY_PLAYER_ID"
        );

        try {
          sessionStorage.clear();
        } catch (_) {}

        storedToken = "";
        storedSessionId = "";
        storedPlayerId = "";

        activeAgentToken = "";
        token = tokenFromUrl;
      }

    } catch (error) {

      console.warn(
        "[Spy Party] Vérification session active impossible",
        error
      );
    }
  }

  if (tokenFromUrl && storedToken && tokenFromUrl !== storedToken && storedSessionId && storedPlayerId) {
    activeAgentToken = storedToken;
    renderLoading("Analyse d'une carte étrangère…");
    try {
      const infiltration = await call("submitInfiltration")({
        sessionId: storedSessionId,
        playerId: storedPlayerId,
        targetToken: tokenFromUrl
      });
      const own = await call("claimAgent")({ token: storedToken });
      const { sessionId, playerId, player, missionMeta, appConfig } = own.data;
      applyMissionMeta(missionMeta || {});
      applyAppConfig(appConfig || {});
      renderPlayerTerminal(sessionId, playerId, player);
      switchTab("missions");
      const intel = infiltration.data && infiltration.data.intelReward;
      missionMessage((infiltration.data.message || "Infiltration réussie.") + (intel && intel.value ? ` Renseignement obtenu : ${intel.value}` : ""), "success");
      history.replaceState({}, "", playerTerminalUrl(storedToken, "missions"));
      return;
    } catch (error) {
      renderPlayerError(`${errorText(error)} Votre propre identité a été conservée.`);
      return;
    }
  }

  if (tokenFromUrl) {
    localStorage.setItem("SPY_AGENT_TOKEN", tokenFromUrl);
    token = tokenFromUrl;
  }
  activeAgentToken = token;

  if (!token) {
    renderNoAgent();
    return;
  }

  renderLoading("Authentification de la carte agent…");
  try {
    const result = await call("claimAgent")({ token });
    const { sessionId, playerId, player, missionMeta, appConfig } = result.data;
    applyMissionMeta(missionMeta || {});
    applyAppConfig(appConfig || {});
    localStorage.setItem("SPY_SESSION_ID", sessionId);
    localStorage.setItem("SPY_PLAYER_ID", playerId);
    localStorage.setItem("SPY_AGENT_TOKEN", token);

    if (locationFromUrl) {
      const scannedLocation = locationQrEntry.scan || locationFromUrl;
      locationQrEntry = { scan: null, error: null };
      await renderLocation(sessionId, playerId, player, scannedLocation);
    } else {
      renderPlayerTerminal(sessionId, playerId, player);
    }
  } catch (error) {
    renderPlayerError(errorText(error));
  }
}


// ============================================================================
// MODE TEST — LIBERER UN AGENT / REINITIALISER LE TERMINAL
// ============================================================================

function spyTerminalTestToolsEnabled() {
  try {
    const params =
      new URLSearchParams(
        window.location.search
      );

    if (params.get("test") === "1") {
      localStorage.setItem(
        "SPY_TEST_MODE",
        "1"
      );
    }

    if (params.get("test") === "0") {
      localStorage.removeItem(
        "SPY_TEST_MODE"
      );
    }

    return (
      params.get("test") === "1" ||
      localStorage.getItem(
        "SPY_TEST_MODE"
      ) === "1"
    );

  } catch (_) {
    return false;
  }
}


async function resetSpyTerminalForTest(button) {

  const sessionId =
    currentPlayerSessionId;

  const playerId =
    currentPlayerId;

  const agentCode =
    currentPlayer &&
    currentPlayer.agentCode
      ? currentPlayer.agentCode
      : "cet agent";

  if (!sessionId || !playerId) {
    alert(
      "Aucun agent n'est actuellement connecté à ce terminal."
    );
    return;
  }

  const confirmed =
    confirm(
      `MODE TEST\n\n` +
      `Libérer ${agentCode} de ce terminal ?\n\n` +
      `La progression de l'agent sera conservée.\n` +
      `Seule l'association avec cet appareil sera supprimée.`
    );

  if (!confirmed) {
    return;
  }

  if (button) {
    button.disabled = true;
    button.textContent =
      "RÉINITIALISATION…";
  }

  try {

    // 1. Libère réellement l'agent côté serveur
    await call(
      "releaseMyAgent"
    )({
      sessionId,
      playerId
    });

    // 2. Coupe les listeners du terminal
    try {
      if (
        Array.isArray(playerUnsubs)
      ) {
        playerUnsubs.forEach(
          unsubscribe => {
            try {
              unsubscribe();
            } catch (_) {}
          }
        );

        playerUnsubs.length = 0;
      }
    } catch (_) {}

    // 3. Ferme éventuellement la caméra QR
    try {
      closeQrScanner();
    } catch (_) {}

    // 4. Déconnecte Firebase Auth
    try {
      await auth.signOut();
    } catch (_) {}

    // 5. Supprime l'identité locale de l'agent
    try {
      localStorage.removeItem(
        "SPY_AGENT_TOKEN"
      );

      localStorage.removeItem(
        "SPY_SESSION_ID"
      );

      localStorage.removeItem(
        "SPY_PLAYER_ID"
      );

      // SPY_TEST_MODE est volontairement conservé
      // afin de pouvoir enchaîner les agents pendant les tests.
    } catch (_) {}

    // 6. Nettoie l'état temporaire du terminal
    try {
      sessionStorage.clear();
    } catch (_) {}

    /*
     * 7. IMPORTANT :
     * on revient sur une URL SANS ?t=...
     *
     * Sinon le QR présent dans l'URL reconnecterait
     * immédiatement le même agent après le reload.
     */
    const cleanUrl =
      window.location.origin +
      window.location.pathname;

    window.location.replace(
      cleanUrl
    );

  } catch (error) {

    console.error(
      "Reset terminal",
      error
    );

    alert(
      "Impossible de libérer cet agent : " +
      errorText(error)
    );

    if (button) {
      button.disabled = false;
      button.textContent =
        "↻ LIBÉRER / RÉINITIALISER";
    }
  }
}


// Gestion centralisée du bouton, même si le terminal est rerendu.
document.addEventListener(
  "click",
  event => {
    const button =
      event.target.closest(
        "#spyTerminalResetButton"
      );

    if (!button) {
      return;
    }

    resetSpyTerminalForTest(
      button
    );
  }
);


function renderNoAgent() {
  setAccent(COLORS.SIS);
  app.innerHTML = `
    <div class="shell"><div class="wrap narrow">
      <section class="hero"><div class="eyebrow">SPY PARTY // TERMINAL</div><h1>Agent non identifié</h1></section>
      <section class="card"><p class="muted">Scannez d'abord votre carte agent. Le terminal mémorisera ensuite votre identité sur cet appareil.</p></section>
    </div></div>
  `;
}

function renderPlayerError(message) {
  app.innerHTML = `
    <div class="shell"><div class="wrap narrow">
      <section class="hero"><div class="eyebrow">SPY PARTY // TERMINAL</div><h1>Accès refusé</h1></section>
      <section class="card"><div class="notice error">${esc(message)}</div>${activeAgentToken ? `<a class="button link-button" href="${playerTerminalUrl()}">RETOURNER AU TERMINAL</a>` : ""}</section>
    </div></div>
  `;
}

let disposeDepartureTerminal = null;
function renderPlayerTerminal(sessionId, playerId, initialPlayer) {
  if (typeof locationRenderGeneration !== "undefined") locationRenderGeneration++;
  if (disposeDepartureTerminal) disposeDepartureTerminal();
  stopPlayerListeners();
  let terminalClosed = false, superseded = false, departureControls = null, checkmateControls = null;
  disposeDepartureTerminal = () => { superseded = true; departureControls?.dispose(); checkmateControls?.dispose(); };
  const closeTerminal = (message, status = "ACCESS_LOST") => {
    if (superseded) return;
    terminalClosed = true;
    checkmateControls?.dispose();
    stopPlayerListeners();
    try { closeQrScanner(); } catch (_) {}
    currentPlayer = null;
    currentSession = null;
    currentPlayerSessionId = null;
    currentPlayerId = null;
    currentNotifications = [];
    currentAgencyMissions = {};
    currentScores = {};
    SpyDepartures.renderClosed({ host: app, message, status });
    // A permission event can precede a lost callable reply: keep only its confirmed retry.
    departureControls?.restorePendingTo(app);
  };
  // Gate queued callbacks so a stale snapshot cannot rebuild a closed terminal.
  const watch = (ref, next) => ref.onSnapshot(snap => {
    if (!terminalClosed && !superseded) { next(snap); checkmateControls?.update(); }
  }, error => {
    if (terminalClosed || superseded) return;
    if (ref === playerRef && initialPlayer.participation && SpyDepartures.isPermissionDenied(error)) {
      closeTerminal("L'accès à cette fiche a changé. Un retrait ou un changement de téléphone est possible : contactez l'organisateur.");
    } else {
      missionMessage(errorText(error), "error");
    }
  });
  currentPlayerSessionId = sessionId;
  currentPlayerId = playerId;
  currentPlayer = initialPlayer;
  currentSession = null;
  currentAgencyMissions = {};
  currentScores = {};
  currentNotifications = [];
  notificationSnapshotInitialized = false;
  applyPlayerVisuals(initialPlayer);

  app.innerHTML = `
    <div class="shell player-shell">
      ${spyTerminalTestToolsEnabled() ? '<button id="spyTerminalResetButton" type="button" title="Mode test : libérer cet agent et nettoyer ce terminal" style="position:fixed;top:10px;right:10px;z-index:9999;padding:7px 10px;border:1px solid rgba(255,255,255,.28);border-radius:8px;background:rgba(10,10,14,.82);color:#fff;font-size:10px;font-weight:700;letter-spacing:.05em;opacity:.68;cursor:pointer;">↻ LIBÉRER / RÉINITIALISER</button>' : ""}
      <div class="wrap player-wrap">
        <section class="hero">
          <div class="eyebrow" id="playerBrand">${esc(APP_META.productName.toUpperCase())} // ${esc(APP_META.era)}</div>
          <div class="player-identity">
            ${initialPlayer.agencyLogoUrl
              ? `<div class="agency-mark"><img src="${esc(initialPlayer.agencyLogoUrl)}" alt="${esc(initialPlayer.agencyId)}" onerror="this.parentElement.textContent='${esc(initialPlayer.agencyId)}'"></div>`
              : `<div class="agency-mark">${esc(initialPlayer.agencyId)}</div>`}
            <div class="player-identity-copy">
              <div class="eyebrow">AGENCE</div>
              <div class="agency-name">${esc(initialPlayer.agencyId)}</div>
              <div class="agent-code">AGENT ${esc(displayAgentCode(initialPlayer.agencyId, initialPlayer.agentCode))}</div>
            </div>
          </div>
          <div class="badges">
            <span class="badge">Session ${esc(sessionId)}</span>
            <span id="playerSessionStatus" class="badge">…</span>
            <span class="badge">T+ <strong id="playerTimer">00:00</strong></span>
          </div>
        </section>

        <div data-panel="terminal" id="player-panel-terminal">
          <section class="card">
            <div class="eyebrow">Votre score</div>
            <div id="myScore" class="secret-value">${Number(initialPlayer.score || 0)}</div>
          </section>

          <section class="card">
            <div class="eyebrow">Protocole de reconnaissance</div>
            <h2>Votre signature d'agence</h2>
            <div id="recognitionProtocol" class="protocol"></div>
          </section>

          <section class="card">
            <div class="eyebrow">RENSEIGNEMENTS</div>
            <h2>Dossier secret</h2>
            <div id="classicSecretDocuments"></div>
            <div id="acquiredIntel"></div>
            <p class="muted">Informations confidentielles, renseignements obtenus en mission et transmissions de votre agence.</p>
          </section>

          <section class="card">
            <div class="eyebrow">Données interceptées</div>
            <h2>Rapport de force</h2>
            <div id="playerScores">${scoresHtml({}, initialPlayer.agencyId)}</div>
          </section>
        </div>

        <div data-panel="alerts" id="player-panel-alerts" hidden>
          <section class="card notifications-card">
            <div class="eyebrow">Centre de transmissions</div>
            <h2 id="notificationsTitle" tabindex="-1">Notifications & messages</h2>
            <p class="muted">Les informations adverses restent limitées. Votre fil affiche surtout l'activité de votre propre agence et les messages du Centre.</p>
            <div id="notifications"></div>
          </section>
        </div>

        <div data-panel="missions" id="player-panel-missions" hidden>
          <section id="classicPendingContacts" class="card" hidden></section>
          <section id="classicAgencyReady" class="card" hidden></section>
          <section class="card mission-board-card">
            <div class="eyebrow">Briefing opérationnel</div>
            <h2>Votre mission</h2>
            <p class="muted">Un seul ordre personnel à la fois. Dès qu'il est accompli ou abandonné, le Centre vous transmet automatiquement la mission suivante.</p>
            <button id="openCollectedInfo" type="button" class="button full collected-info-shortcut" aria-controls="collectedInfoPlayer">Transmettre une phrase adverse</button>
            <div id="missionBoard"></div>
          </section>
          <div id="collectedInfoHost"></div>
        </div>
        <div data-panel="rules" id="player-panel-rules" hidden>

          <section class="card">
            <div class="eyebrow">AIDE RAPIDE</div>
            <h2>Vous ne savez plus quoi faire ?</h2>

            <div class="notice compact">
              <strong>1.</strong> Ouvrez <strong>MISSIONS</strong>.<br>
              <strong>2.</strong> Lisez votre mission active.<br>
              <strong>3.</strong> Utilisez le bouton proposé dans la mission.<br>
              <strong>4.</strong> Vérifiez vos <strong>alertes</strong> et vos <strong>renseignements</strong>.
            </div>

            <p class="muted">
              Spy Party est un jeu d'observation, de rencontres et d'échanges.
              Si vous êtes bloqué, parlez aux autres agents.
            </p>
          </section>

          <section class="card">
            <div class="eyebrow">🔎 QR & EXPLORATION</div>
            <h2>Je dois trouver un QR</h2>

            <p>
              Les QR sont cachés dans les différentes pièces et zones de jeu.
              Explorez et fouillez <strong>discrètement</strong>.
            </p>

            <p class="muted">
              Ne déplacez jamais un QR. Utilisez le bouton
              <strong>SCANNER</strong> directement dans votre mission.
              Un QR découvert n'est pas forcément utile immédiatement.
            </p>
          </section>

          <section class="card">
            <div class="eyebrow">🕵️ IDENTIFICATION</div>
            <h2>Je dois trouver un agent</h2>

            <p>
              Observez les joueurs, discutez avec eux et utilisez votre
              <strong>protocole de reconnaissance</strong>.
            </p>

            <p class="muted">
              Certaines missions demandent un agent étranger.
              D'autres imposent une agence précise :
              <strong>SIS, CIA, KGB ou SDECE</strong>.
              Quand vous pensez avoir trouvé la bonne personne,
              obtenez son matricule et encodez-le dans votre mission.
            </p>
          </section>

          <section class="card">
            <div class="eyebrow">🤝 AUTHENTIFICATION</div>
            <h2>On me demande de confirmer une rencontre</h2>

            <p>
              Une authentification signifie que les deux joueurs
              se sont <strong>réellement rencontrés</strong>.
            </p>

            <p class="muted">
              Consultez la notification reçue et confirmez depuis votre terminal.
              Un matricule simplement communiqué à distance ne suffit pas.
            </p>
          </section>

          <section class="card">
            <div class="eyebrow">📁 RENSEIGNEMENTS</div>
            <h2>À quoi servent mes renseignements ?</h2>

            <p>
              Ils sont conservés dans la rubrique
              <strong>RENSEIGNEMENTS</strong> de votre terminal.
            </p>

            <p class="muted">
              Certains sont présents dès le départ, d'autres sont obtenus
              pendant les missions ou transmis par votre agence.
              Vous pouvez les partager, les négocier ou les garder secrets.
              Certaines opérations demandent de croiser plusieurs informations.
            </p>
          </section>

          <section class="card">
            <div class="eyebrow">🏢 OPÉRATIONS D'AGENCE</div>
            <h2>Qu'est-ce qu'une opération collective ?</h2>

            <p>
              C'est une mission commune aux agents de votre service.
              Elle peut demander plusieurs agents, plusieurs lieux
              ou plusieurs renseignements.
            </p>

            <p class="muted">
              Certaines opérations sont chronométrées.
              Communiquez avec votre agence : personne ne peut forcément
              résoudre une opération seul.
            </p>
          </section>

          <section class="card">
            <div class="eyebrow">🔔 ALERTES</div>
            <h2>Regardez vos transmissions</h2>

            <p>
              Le bouton <strong>NOTIFICATIONS</strong> dans la barre du bas signale les demandes d'authentification,
              les messages du Centre et certaines informations utiles
              à votre agence.
            </p>

            <p class="muted">
              Le compteur indique les messages non lus et les demandes à confirmer. Ouvrez <strong>NOTIFICATIONS</strong> pour les consulter.
            </p>
          </section>

          <section class="card">
            <div class="eyebrow">⚠️ À RETENIR</div>
            <h2>Les règles essentielles</h2>

            <p>
              • Vous pouvez mentir, bluffer et cacher votre agence.<br>
              • Vous pouvez partager volontairement vos renseignements.<br>
              • Ne prenez jamais le téléphone d'un autre joueur.<br>
              • Ne regardez pas son écran sans son accord.<br>
              • Ne déplacez pas les QR.<br>
              • Une rencontre demandée par le jeu doit réellement avoir lieu.
            </p>
          </section>

        </div>

<nav class="bottom-nav" aria-label="Navigation du joueur">
        <button type="button" data-tab="terminal" class="active" aria-pressed="true" aria-controls="player-panel-terminal"><span class="nav-icon" aria-hidden="true">⌁</span><span class="nav-label">Terminal</span></button>
        <button type="button" data-tab="missions" aria-pressed="false" aria-controls="player-panel-missions"><span class="nav-icon" aria-hidden="true">◎</span><span class="nav-label">Missions</span></button>
        <button id="notificationBell" type="button" data-tab="alerts" class="notification-bell notification-nav" aria-pressed="false" aria-controls="player-panel-alerts" aria-label="Notifications : aucun message non lu ni demande en attente"><span class="nav-icon" aria-hidden="true">🔔 <span id="notificationCount" hidden>0</span></span><span class="nav-label">Notifications</span></button>
        <button type="button" data-tab="rules" aria-pressed="false" aria-controls="player-panel-rules"><span class="nav-icon" aria-hidden="true">?</span><span class="nav-label">Aide</span></button>
      </nav>
    </div>
  `;

  document.querySelectorAll(".bottom-nav button[data-tab]").forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });
  const notificationBell = document.getElementById("notificationBell");
  if (notificationBell) notificationBell.onclick = openPlayerNotifications;
  const collectedInfoShortcut = document.getElementById("openCollectedInfo");
  if (collectedInfoShortcut) collectedInfoShortcut.onclick = openCollectedInfoForm;

  document.getElementById("missionBoard").onclick = handleMissionAction;
  document.getElementById("notifications").onclick = handleNotificationAction;

  renderProtocol();
  renderIntel();
  renderNotifications();
  renderMissionBoard();
  departureControls = SpyDepartures.mountPlayer({
    host: app.querySelector('[data-panel="terminal"]'), call, errorText,
    getContext: () => ({ sessionId, playerId, player: currentPlayer, session: currentSession }),
    onExit: closeTerminal
  });

  const sessionRef = db.collection("sessions").doc(sessionId);
  const playerRef = sessionRef.collection("players").doc(playerId);

  playerUnsubs.push(
    watch(sessionRef.collection("public").doc("appConfig"), snap => {
      if (!snap.exists) return;
      applyAppConfig(snap.data() || {});
      applyPlayerVisuals(currentPlayer);
    })
  );

  playerUnsubs.push(
    watch(sessionRef.collection("public").doc("missionMeta"), snap => {
      if (!snap.exists) return;
      const data = snap.data() || {};
      applyMissionMeta(data.missions || {});
      renderMissionBoard();
    })
  );

  playerUnsubs.push(watch(playerRef, snap => {
    if (!snap.exists) return;
    currentPlayer = snap.data();
    const participationStatus = currentPlayer.participation?.status;
    if (["LEFT", "REMOVED"].includes(participationStatus)) {
      closeTerminal(participationStatus === "LEFT"
        ? "Votre départ est enregistré. Votre dossier et vos points antérieurs sont conservés."
        : "L'organisateur a retiré ce personnage de la partie. Votre dossier et vos points antérieurs sont conservés.", participationStatus);
      return;
    }
    if (currentPlayer.participation && currentPlayer.uid !== auth.currentUser?.uid) {
      closeTerminal("Cette fiche n'est plus associée à ce téléphone. Contactez l'organisateur pour la récupérer.");
      return;
    }
    departureControls?.refresh();
    applyPlayerVisuals(currentPlayer);
    updatePlayerHeader();
    renderProtocol();
    renderIntel();
    renderMissionBoard();
  }));

  playerUnsubs.push(watch(sessionRef, snap => {
    if (!snap.exists) return;
    currentSession = snap.data();
    if(currentSession.classicV3) {
      applyMissionMeta(currentSession.classicV3.missions);
      syncClassicClock(sessionId,playerId);
    }
    departureControls?.refresh();
    refreshCollectedInfoPlayer();

    if (
      String(currentSession.status || "").toUpperCase() === "FINISHED"
    ) {
      renderFinalResultsScreen();
      return;
    }

    updatePlayerHeader();
    renderMissionBoard();
  }));

  playerUnsubs.push(watch(sessionRef.collection("scores"), snap => {
    currentScores = {};
    snap.forEach(doc => currentScores[doc.id] = doc.data());
    if (
      currentSession &&
      String(currentSession.status || "").toUpperCase() === "FINISHED"
    ) {
      renderFinalResultsScreen();
      return;
    }

    const box = document.getElementById("playerScores");
    if (box) box.innerHTML = scoresHtml(currentScores, currentPlayer.agencyId);
  }));

  const agencyAccess = SpyAgencyAccess.connect({
    call,
    getContext: () => ({ uid: terminalClosed || superseded ? null : auth.currentUser?.uid,
      sessionId: currentPlayerSessionId, playerId: currentPlayerId, agencyId: currentPlayer?.agencyId }),
    subscribe: agencyId => watch(sessionRef.collection("agencyMissions").where("agencyId", "==", agencyId), snap => {
      currentAgencyMissions = {};
      snap.forEach(doc => { const row = doc.data(); currentAgencyMissions[row.missionId] = row; });
      renderMissionBoard();
    }),
    onError: message => missionMessage(message, "error")
  });
  playerUnsubs.push(() => agencyAccess.dispose());

  playerUnsubs.push(watch(playerRef.collection("notifications"), snap => {
    const previousIds = new Set(currentNotifications.map(row => row.id));
    const nextRows = [];
    snap.forEach(doc => nextRows.push({ id: doc.id, ...doc.data() }));
    const newRows = notificationSnapshotInitialized
      ? nextRows.filter(row => !previousIds.has(row.id) && !["M01_REQUEST", "M07_REQUEST"].includes(String(row.type || "").toUpperCase()))
      : [];
    currentNotifications = nextRows;
    renderNotifications();
    if (notificationSnapshotInitialized && newRows.length) {
      newRows.sort((a, b) => timestampMs(b.createdAt) - timestampMs(a.createdAt));
      showNotificationToast(newRows[0]);
    }
    notificationSnapshotInitialized = true;
  }));

  if (typeof SpyCheckmateLetters !== "undefined") checkmateControls = SpyCheckmateLetters.mount({
    missionHost: document.getElementById("missionBoard")?.parentElement, call,
    getContext: () => ({ uid: auth.currentUser?.uid, sessionId: currentPlayerSessionId,
      playerId: currentPlayerId, player: currentPlayer, session: currentSession })
  });
  checkmateControls?.update(true);
  playerTimer = setInterval(() => {
    if (terminalClosed || superseded) return;
    updatePlayerHeader();
    refreshTimedMissionCard();
    if(currentSession?.classicV3 && Date.now()-lastHeartbeatMs>60000 && document.visibilityState!=="hidden") syncClassicClock(sessionId,playerId);
  }, 1000);

  if (initialTab === "missions") switchTab("missions");
}

function missionMessage(text, type = "") {
  missionFeedback = { text, type };
  const box = document.getElementById("missionMessage");
  if (box) {
    box.innerHTML = `<div class="notice ${esc(type)}">${esc(text)}</div>`;
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function refreshTimedMissionCard() {

  // BUILD 0.9 — réveil du gate Rendezvous.
  // Seulement pour un agent ayant terminé
  // son parcours personnel.
  const gate09 =
    agencyMissionState("M10") || {};

  const gateStatus09 =
    String(
      gate09.status || "LOCKED"
    ).toUpperCase();

  if (
    currentSession &&
    currentSession.status === "RUNNING" &&
    currentPlayer &&
    !activePersonalMissionId() &&
    gateStatus09 === "LOCKED"
  ) {
    const now09 =
      Date.now();

    const last09 =
      Number(
        window.__SPY_GATE_LAST_SYNC_09 ||
        0
      );

    if (
      now09 - last09 >=
      60000
    ) {
      window.__SPY_GATE_LAST_SYNC_09 =
        now09;

      call(
        "syncMyRendezvousGate09"
      )({
        sessionId:
          currentPlayerSessionId,

        playerId:
          currentPlayerId
      }).catch(error => {
        console.error(
          "Rendezvous gate 0.9",
          error
        );
      });
    }
  }


  // M10 Rendezvous
  const rendezvousState08 =
    agencyMissionState("M10");

  const rendezvousCountdown =
    document.getElementById(
      "rendezvousCountdown"
    );

  if (rendezvousCountdown) {
    const remaining08 =
      rendezvousRemainingMsClient(
        rendezvousState08
      );

    if (remaining08 !== null) {
      rendezvousCountdown.textContent =
        formatCountdown(remaining08);

      rendezvousCountdown.classList.toggle(
        "priority",
        remaining08 > 0 &&
        remaining08 <= 60 * 1000
      );

      rendezvousCountdown.classList.toggle(
        "urgent",
        remaining08 > 0 &&
        remaining08 <= 20 * 1000
      );

      const label =
        document.getElementById(
          "rendezvousCountdownLabel"
        );

      if (
        label &&
        remaining08 <= 0
      ) {
        label.textContent =
          "FENÊTRE EXPIRÉE — RESCANNEZ POUR RELANCER";
      }
    }
  }


  const personalMissionId = activePersonalMissionId();
  const personalMeta = personalMissionId ? (MISSION_META[personalMissionId] || {}) : {};
  const personalState = personalMissionId && currentPlayer && currentPlayer.missions
    ? (currentPlayer.missions[personalMissionId] || {})
    : {};

  if (personalMeta.type === "QR_RACE" && String(personalState.status || "").toUpperCase() === "ACTIVE") {
    const personalRemaining = personalTimedRemainingMsClient(personalMissionId, personalState);
    const personalCountdown = document.getElementById("personalMissionCountdown");
    if (personalCountdown) {
      personalCountdown.textContent = formatCountdown(personalRemaining);
      personalCountdown.classList.toggle("priority", personalRemaining > 0 && personalRemaining <= 2 * 60 * 1000);
      personalCountdown.classList.toggle("urgent", personalRemaining > 0 && personalRemaining <= 30 * 1000);
    }
    if (personalRemaining <= 0 && currentSession && currentSession.status === "RUNNING" && personalExpiryRequestedFor !== personalMissionId) {
      personalExpiryRequestedFor = personalMissionId;
      call("expirePersonalTimedMission")({
        sessionId: currentPlayerSessionId,
        playerId: currentPlayerId,
        missionId: personalMissionId
      }).then(response => {
        if (response.data && response.data.expired) missionMessage("Temps écoulé. Mission échouée : un nouvel ordre vous est transmis.", "error");
      }).catch(error => console.error("Personal timed expiry", error));
    }
  } else {
    personalExpiryRequestedFor = "";
  }

  const triangulationState =
    agencyMissionState("M15");

  const triangulationRemaining =
    triangulationRemainingMsClient(
      triangulationState
    );

  const triangulationCountdown =
    document.getElementById(
      "triangulationCountdown"
    );

  if (
    triangulationCountdown &&
    triangulationRemaining !== null
  ) {
    triangulationCountdown.textContent =
      formatCountdown(
        triangulationRemaining
      );

    triangulationCountdown.classList.toggle(
      "priority",
      triangulationRemaining > 0 &&
      triangulationRemaining <= 2 * 60 * 1000
    );

    triangulationCountdown.classList.toggle(
      "urgent",
      triangulationRemaining > 0 &&
      triangulationRemaining <= 30 * 1000
    );
  }

  const rendezvousState =
    agencyMissionState("M10");

  if (
    rendezvousState &&
    String(
      rendezvousState.status || ""
    ).toUpperCase() === "ACTIVE"
  ) {
    const rendezvousRemaining =
      rendezvousRemainingMsClient(
        rendezvousState
      );

    const rendezvousCountdown =
      document.getElementById(
        "rendezvousCountdown"
      );

    if (rendezvousCountdown) {
      rendezvousCountdown.textContent =
        formatCountdown(
          rendezvousRemaining
        );

      rendezvousCountdown.classList.toggle(
        "priority",
        rendezvousRemaining > 0 &&
        rendezvousRemaining <=
          2 * 60 * 1000
      );

      rendezvousCountdown.classList.toggle(
        "urgent",
        rendezvousRemaining > 0 &&
        rendezvousRemaining <=
          30 * 1000
      );
    }

    if (
      rendezvousRemaining <= 0 &&
      currentSession &&
      currentSession.status === "RUNNING" &&
      !rendezvousExpiryRequested
    ) {
      rendezvousExpiryRequested = true;

      call("expireRendezvous")({
        sessionId:
          currentPlayerSessionId,
        playerId:
          currentPlayerId
      })
      .then(response => {
        if (
          response.data &&
          response.data.expired
        ) {
          missionMessage(
            "Rendez-vous échoué : délai dépassé. Aucun point attribué. Triangulation est désormais disponible.",
            "error"
          );
        }
      })
      .catch(error => {
        rendezvousExpiryRequested = false;
        console.error(
          "Rendezvous expiry",
          error
        );
      });
    }
  } else {
    rendezvousExpiryRequested = false;
  }

  const state = agencyMissionState("M11");
  if (!state || String(state.status || "").toUpperCase() !== "ACTIVE") {
    flashExpiryRequested = false;
    return;
  }

  const remaining = flashRemainingMsClient(state);
  const countdown = document.getElementById("flashCountdown");
  if (countdown) {
    countdown.textContent = formatCountdown(remaining);
    countdown.classList.toggle("priority", remaining > 0 && remaining <= 5 * 60 * 1000);
    countdown.classList.toggle("urgent", remaining > 0 && remaining <= 60 * 1000);
  }

  if (remaining <= 0 && currentSession && currentSession.status === "RUNNING" && !flashExpiryRequested) {
    flashExpiryRequested = true;
    call("expireFlashTransmission")({
      sessionId: currentPlayerSessionId,
      playerId: currentPlayerId
    }).catch(error => {
      flashExpiryRequested = false;
      console.error("Flash expiry", error);
    });
  }
}

async function handleMissionAction(event) {
  const button = event.target.closest("[data-action]");
  if (!button || !currentPlayer) return;
  const action = button.dataset.action;
  const missionId = button.dataset.mission || activePersonalMissionId();
  const sessionId = currentPlayerSessionId;
  const playerId = currentPlayerId;

  if (action === "scan-qr") {
    openQrScanner(button.dataset.mission || "");
    return;
  }

  if (action === "abandon") {
    const meta = MISSION_META[missionId] || {};
    const confirmed = confirm(
      `Abandonner « ${meta.name || missionId} » ?\n\nVous ne gagnerez aucun point pour cette mission et le Centre vous transmettra immédiatement la suivante.`
    );
    if (!confirmed) return;
  }

  button.disabled = true;
  try {
    if (action === "abandon") {
      const response = await call("abandonMission")({ sessionId, playerId, missionId });
      missionMessage(response.data.message || "Mission abandonnée.", "pending");

    } else if (action === "family-contact") {
      const input = document.getElementById("familyTarget");
      const rawCode = String(input && input.value || "").trim();
      if (!rawCode) {
        missionMessage("Encodez le matricule de l'agent rencontré.", "error");
        return;
      }
      const targetCode = displayAgentCode(currentPlayer.agencyId, rawCode);
      missionMessage(`Authentification de l'Agent ${targetCode} en cours…`, "pending");
      const response = await call("submitFamilyContact")({ sessionId, playerId, targetCode });
      missionMessage(
        response.data.message || "Contact enregistré.",
        response.data.status === "CONFIRMED" ? "success" : "pending"
      );
      if (input) input.value = "";

    } else if (action === "foreign-request") {
      const input = document.getElementById("foreignTarget");
      const targetCode = String(input && input.value || "").trim().toUpperCase();
      if (!targetCode) {
        missionMessage("Encodez le matricule de l'agent étranger rencontré.", "error");
        return;
      }
      missionMessage(`Demande d'authentification envoyée à ${targetCode}…`, "pending");
      const response = await call("requestForeignContact")({ sessionId, playerId, targetCode });
      missionMessage(
        response.data.message || "Demande envoyée.",
        response.data.status === "CONFIRMED" ? "success" : "pending"
      );
      if (input) input.value = "";

    } else if (action === "submit-intel") {
      const input = document.getElementById(`intel-${missionId}`);
      const answer = String(input && input.value || "").trim();
      const response = await call("submitIntelMission")({ sessionId, playerId, missionId, answer });
      missionMessage(response.data.message || "Transmission traitée.", response.data.status === "SUCCESS" ? "success" : "error");

    } else if (action === "submit-answer") {
      const input = document.getElementById(`answer-${missionId}`);
      const answer = String(input && input.value || "").trim();
      const response = await call("submitMissionAnswer")({ sessionId, playerId, missionId, answer });
      missionMessage(response.data.message || "Transmission traitée.", response.data.status === "SUCCESS" ? "success" : "error");

    } else if (action === "checkmate") {
      const response = await call("submitCheckmate")({
        sessionId,
        playerId,
        target: document.getElementById("check-target").value,
        location: document.getElementById("check-location").value,
        time: document.getElementById("check-time").value,
        code: document.getElementById("check-code").value
      });
      missionMessage(response.data.message || "Transmission finale traitée.", response.data.status === "SUCCESS" ? "success" : "error");
    }
  } catch (error) {
    missionMessage(errorText(error), "error");
  } finally {
    button.disabled = false;
  }
}

async function handleNotificationAction(event) {
  const button = event.target.closest(".notification-action");
  if (!button || !currentPlayer) return;
  const sessionId = currentPlayerSessionId;
  const playerId = currentPlayerId;
  button.disabled = true;

  try {
    if (button.dataset.familyCode) {
      const targetCode = displayAgentCode(currentPlayer.agencyId, button.dataset.familyCode);
      const response = await call("submitFamilyContact")({ sessionId, playerId, targetCode });
      switchTab("missions");
      missionMessage(response.data.message || "Authentification traitée.", response.data.status === "CONFIRMED" ? "success" : "pending");
      return;
    }

    if(button.dataset.rejectContact) {
      const response=await call("classicV3RejectContact")({sessionId,playerId,contactId:button.dataset.rejectContact});
      switchTab("missions");missionMessage(response.data.message,"pending");return;
    }
    const response = await call("confirmForeignContact")({
      sessionId,
      playerId,
      contactId: button.dataset.contact
    });
    switchTab("missions");
    missionMessage(response.data.message || "Contact confirmé.", "success");
  } catch (error) {
    missionMessage(errorText(error), "error");
  } finally {
    button.disabled = false;
  }
}

async function renderLocation(sessionId, playerId, player, locationScan, selectedMissionId = "") {
  const generation = ++locationRenderGeneration;
  if (typeof disposeDepartureTerminal === "function") disposeDepartureTerminal();
  currentPlayer = player;
  currentPlayerSessionId = sessionId;
  currentPlayerId = playerId;
  stopPlayerListeners();
  applyPlayerVisuals(player);
  try {
    const scanFields = SpyLocationQr.fields(locationScan);
    const locationId = scanFields.locationId;
    renderLoading(selectedMissionId ? `Validation du point ${locationId} pour ${selectedMissionId}…` : "Choix de la mission…");
    if (!selectedMissionId) {
      const response = await call("getScanMissionChoices")({ sessionId, playerId, ...scanFields });
      if (generation !== locationRenderGeneration) return;
      const data = response.data || {};
      if (data.sessionId !== sessionId || data.playerId !== playerId || data.locationId !== locationId || !Array.isArray(data.choices)) throw new Error("Choix de mission non confirmé. Revenez au terminal.");
      SpyScanRouting.showChoices({ host: app, locationId, choices: data.choices,
        returnUrl: playerTerminalUrl(activeAgentToken, "missions"), errorText,
        onSelect: missionId => generation === locationRenderGeneration
          ? renderLocation(sessionId, playerId, player, scanFields, missionId) : undefined });
      return;
    }
    const result = await call("scanLocation")({ sessionId, playerId, ...scanFields, missionId: selectedMissionId, ...(globalThis.SpyClassicV3 ? { operationId: globalThis.SpyClassicV3.operationId() } : {}) });
    if (generation !== locationRenderGeneration) return;
    if (result.data?.operation?.missionId !== selectedMissionId) throw new Error("Le serveur n'a pas confirmé la mission choisie. Revenez au terminal.");
    renderOperationScreen(sessionId, playerId, player, result.data.location || { id: locationId }, result.data.operation);
  } catch (error) {
    if (generation === locationRenderGeneration) renderPlayerError(errorText(error));
  }
}

function renderOperationScreen(sessionId, playerId, player, loc, operation, message = "") {
  const missionId = operation.missionId || "";
  const tone = operation.tone || "pending";
  const operationImage = operation.imageUrl || loc.imageUrl || (MISSION_META[missionId] && MISSION_META[missionId].imageUrl) || APP_META.defaultMissionImageUrl || "";
  applyPlayerVisuals(player);
  app.innerHTML = `
    <div class="shell"><div class="wrap narrow">
      <section class="hero">
        <div class="eyebrow">${esc(operation.classification || "POINT DE TERRAIN")} // ${esc(operation.locationId || loc.id || "")}</div>
        <h1>${esc(operation.title || loc.name || loc.id || "Opération")}</h1>
        <div class="badges">
          <span class="badge">${esc(player.agencyId)} · ${esc(displayAgentCode(player.agencyId, player.agentCode))}</span>
          ${operation.stateLabel ? `<span class="badge ${tone === "success" ? "live" : ""}">${esc(operation.stateLabel)}</span>` : ""}
        </div>
      </section>

      <section class="card operation-card ${tone}">
        ${operationImage ? `<img class="operation-image" src="${esc(operationImage)}" alt="" onerror="this.remove()">` : ""}
        ${operation.transmission ? `<div class="transmission large">${esc(operation.transmission)}</div>` : ""}
        ${operation.decoderHint ? `<div class="decoder">${esc(operation.decoderHint)}</div>` : ""}
        <h2>${esc(operation.message || "Point identifié")}</h2>
        ${operation.instruction ? `<p>${esc(operation.instruction)}</p>` : ""}
        ${message ? `<div class="notice ${tone === "success" ? "success" : tone === "error" ? "error" : ""}">${esc(message)}</div>` : ""}

        ${operation.answerEnabled ? `
          <div class="mission-form">
            <label class="eyebrow">${esc(operation.prompt || "Transmettre la réponse")}</label>
            <input id="operationAnswer" class="input" placeholder="ENTREZ LE CODE" autocomplete="off" autocapitalize="characters">
            <button id="operationSubmit" class="button primary full">TRANSMETTRE</button>
          </div>
        ` : ""}

        <a class="button link-button full" href="${playerTerminalUrl(activeAgentToken, "missions")}">RETOURNER À LA MISSION</a>
      </section>
    </div></div>
  `;

  const submit = document.getElementById("operationSubmit");
  if (submit) {
    submit.onclick = async () => {
      submit.disabled = true;
      try {
        const answer = document.getElementById("operationAnswer").value;
        const response = await call("submitMissionAnswer")({ sessionId, playerId, missionId, answer });
        renderOperationScreen(sessionId, playerId, player, loc, response.data.operation || operation, response.data.message || "");
      } catch (error) {
        renderOperationScreen(sessionId, playerId, player, loc, operation, errorText(error));
      }
    };
  }

}

auth.onAuthStateChanged(async () => {
  if (booting) return;
  booting = true;
  try {
    if (organizerMode) await runOrganizer();
    else await runPlayer();
  } catch (error) {
    if (organizerMode) renderOrganizerLogin(errorText(error));
    else renderPlayerError(errorText(error));
  } finally {
    booting = false;
  }
});

// === BUILD 0.8 DIRECT QR + ROUTE UI BEGIN ===
const SPY_BUILD_08 = "0.8.2";
const SPY_PROD_URL_08 = "https://spy-party-b48ad.web.app";

function missionLabel08_(missionId) {
  const labels = {
    M01: "Family Reunion",
    M02: "Full Cell",
    M03: "Dead Drop",
    M04: "Eyes Only",
    M05: "Safe Route",
    M06: "Number Station",
    M07: "Foreign Contact",
    M08: "The Courier",
    M09: "Loose Lips",
    M10: "Rendez-vous Radio",
    M11: "Flash Transmission",
    M12: "Operation Checkmate",
    M13: "Mission adaptative",
    M14: "Mission adaptative",
    M15: "Triangulation"
  };
  return labels[missionId] || missionId;
}

function ensureBuild08Styles_() {
  if (document.getElementById("spyBuild08Styles")) return;
  const style = document.createElement("style");
  style.id = "spyBuild08Styles";
  style.textContent = `
    #spyRoute08Fab{position:fixed;right:16px;bottom:16px;z-index:10020;border:1px solid rgba(255,255,255,.22);background:#111827;color:#fff;border-radius:999px;padding:10px 14px;font:700 12px/1.2 system-ui;letter-spacing:.04em;box-shadow:0 12px 32px rgba(0,0,0,.34);cursor:pointer}
    #spyRoute08Panel{position:fixed;right:16px;bottom:66px;z-index:10019;width:min(390px,calc(100vw - 32px));max-height:70vh;overflow:auto;background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,.16);border-radius:18px;padding:18px;box-shadow:0 20px 55px rgba(0,0,0,.45);font-family:system-ui}
    #spyRoute08Panel[hidden]{display:none!important}
    #spyRoute08Panel .r08-eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.12em;opacity:.7}
    #spyRoute08Panel .r08-final{margin-top:14px;padding:12px;border:1px solid rgba(255,255,255,.14);border-radius:12px;background:rgba(255,255,255,.06)}
    #spyRoute08Panel h3{margin:6px 0 8px;font-size:20px}
    #spyRoute08Panel p{margin:6px 0;color:#cbd5e1;font-size:13px;line-height:1.45}
    #spyRoute08Panel ol{margin:14px 0 0;padding-left:22px}
    #spyRoute08Panel li{margin:8px 0;line-height:1.35}
    #spyRoute08Notice{position:fixed;inset:16px 16px auto;z-index:10030;background:#7f1d1d;color:#fff;border-radius:14px;padding:14px 16px;box-shadow:0 16px 40px rgba(0,0,0,.35);font:600 14px/1.4 system-ui}
  `;
  document.head.appendChild(style);
}

function showDirectQrNotice08_(message) {
  ensureBuild08Styles_();
  let notice = document.getElementById("spyRoute08Notice");
  if (!notice) {
    notice = document.createElement("div");
    notice.id = "spyRoute08Notice";
    document.body.appendChild(notice);
  }
  notice.textContent = message;
}

function mountRouteUi08_(routeData) {
  if (!routeData || !Array.isArray(routeData.route) || routeData.route.length === 0) return;
  ensureBuild08Styles_();

  let fab = document.getElementById("spyRoute08Fab");
  let panel = document.getElementById("spyRoute08Panel");

  if (!fab) {
    fab = document.createElement("button");
    fab.id = "spyRoute08Fab";
    fab.type = "button";
    fab.textContent = "MON PARCOURS";
    document.body.appendChild(fab);
  }

  if (!panel) {
    panel = document.createElement("aside");
    panel.id = "spyRoute08Panel";
    panel.hidden = true;
    document.body.appendChild(panel);
  }

  panel.innerHTML = `
    <div class="r08-eyebrow">Spy Party // parcours ${SPY_BUILD_08}</div>
    <h3>${String(routeData.agentCode || "Agent")}</h3>
    <p>M01 est toujours l'ouverture. Les étapes suivantes sont réparties entre les agents pour éviter qu'ils reçoivent la même mission au même rang.</p>
    <ol>${routeData.route.map(id => `<li><strong>${id}</strong> — ${missionLabel08_(id)}</li>`).join("")}</ol>
    ${routeData.finalState ? `<div class="r08-final"><strong>${routeData.finalState.title}</strong><br>${routeData.finalState.message}</div>` : ""}
  `;

  fab.onclick = () => {
    panel.hidden = !panel.hidden;
  };
}

async function fetchMissionRoute08_() {
  let token = "";
  try {
    token = localStorage.getItem("SPY_AGENT_TOKEN") || "";
  } catch (_) {}
  if (!token) return null;

  try {
    const result = await call("getMyMissionRoute08")({ token });
    const data = result && result.data ? result.data : null;
    if (data && data.ok) {
      mountRouteUi08_(data);
      window.__SPY_ROUTE_08 = data;
      return data;
    }
  } catch (error) {
    console.warn("[BUILD 0.8.2] Parcours indisponible", error);
  }
  return null;
}

async function handleDirectLocation08_() {
  // runPlayer -> renderLocation handles this QR once, with an explicit choice.
  // Never issue a parallel token-only scan from a window load callback.
}

window.addEventListener("load", () => {
  setTimeout(() => {
    handleDirectLocation08_();
  }, 350);
});
// === BUILD 0.8 DIRECT QR + ROUTE UI END ===


function refreshCollectedInfoPlayer() {
  const host = document.getElementById("collectedInfoHost");
  if (!host || !currentPlayer) return;
  if (collectedInfoPlayer && !document.getElementById("collectedInfoPlayer")) {
    collectedInfoPlayer.dispose(); collectedInfoPlayer = null;
  }
  if (!collectedInfoPlayer) collectedInfoPlayer = SpyCollectedInfo.mountPlayer({
    host, call, getContext: () => ({ uid: auth.currentUser?.uid, sessionId: currentPlayerSessionId,
      playerId: currentPlayerId, agencyId: currentPlayer?.agencyId, participation: currentPlayer?.participation?.status,
      status: currentSession?.status, config: currentSession?.collectedInfo })
  });
  collectedInfoPlayer?.refresh();
}

function syncClassicClock(sessionId, playerId) {
  const sent=Date.now();lastHeartbeatMs=sent;
  call("classicV3Heartbeat")({sessionId,playerId}).then(response=>{
    if(currentPlayerSessionId===sessionId && Number.isFinite(response.data.serverTimeMs)) serverClockOffsetMs=response.data.serverTimeMs-(sent+Date.now())/2;
  }).catch(()=>{});
}
