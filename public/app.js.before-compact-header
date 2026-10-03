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
  M01: {
    name: "Family Reunion",
    scope: "PERSONAL",
    points: 30,
    icon: "⌁",
    instruction: "Retrouvez 2 agents de votre agence. Utilisez votre protocole de reconnaissance, puis authentifiez chaque rencontre."
  },
  M02: {
    name: "Full Cell",
    scope: "AGENCY",
    points: 100,
    icon: "◎",
    instruction: "Tous les membres de votre agence doivent terminer Family Reunion. La validation est automatique."
  },
  M03: {
    name: "Dead Drop",
    scope: "PERSONAL",
    points: 20,
    icon: "⌖",
    instruction: "Trouvez Dead Drop Alpha et scannez son QR code.",
    prerequisite: "M01"
  },
  M04: {
    name: "Eyes Only",
    scope: "PERSONAL",
    points: 30,
    icon: "◈",
    instruction: "Trouvez le Poste d'écoute, scannez son QR puis exploitez le document présent sur place.",
    prerequisite: "M03"
  },
  M05: {
    name: "Safe Route",
    scope: "PERSONAL",
    points: 50,
    icon: "→",
    instruction: "Suivez les relais dans l'ordre indiqué par le terminal : Central téléphonique → Archives → Valise diplomatique.",
    prerequisite: "M03"
  },
  M06: {
    name: "Numbers Station",
    scope: "PERSONAL",
    points: 50,
    icon: "◷",
    instruction: "Trouvez la Radio clandestine, scannez son QR et décodez la transmission.",
    prerequisite: "M04"
  },
  M07: {
    name: "Foreign Contact",
    scope: "PERSONAL",
    points: 40,
    icon: "◎",
    instruction: "Rencontrez un agent d'une autre agence et faites authentifier la rencontre.",
    prerequisite: "M01"
  },
  M08: {
    name: "The Courier",
    scope: "PERSONAL",
    points: 70,
    icon: "◆",
    instruction: "Un autre agent détient le mot de code recherché. Négociez, échangez ou bluffez pour l'obtenir.",
    prerequisite: "M07"
  },
  M09: {
    name: "Loose Lips",
    scope: "PERSONAL",
    points: 80,
    icon: "◆",
    instruction: "Obtenez le code opérationnel du KGB. Vous pouvez négocier, échanger ou bluffer.",
    prerequisite: "M07"
  },
  M10: {
    name: "Rendezvous",
    scope: "AGENCY",
    points: 120,
    icon: "◉",
    instruction: "3 agents de votre agence doivent scanner Dead Drop Alpha dans une fenêtre de 2 minutes.",
    prerequisite: "M02"
  },
  M11: {
    name: "Flash Transmission",
    scope: "AGENCY",
    points: 100,
    icon: "◷",
    instruction: "Une transmission prioritaire devient disponible à T+55 min. Rejoignez alors le Poste d'écoute.",
    activationMinutes: 55
  },
  M12: {
    name: "Operation Checkmate",
    scope: "AGENCY",
    points: 300,
    icon: "♜",
    instruction: "Transmettez CIBLE, LIEU, HEURE et CODE à partir des renseignements collectés.",
    prerequisite: "M11"
  }
};

const PERSONAL_IDS = ["M01", "M03", "M04", "M05", "M06", "M07", "M08", "M09"];
const AGENCY_IDS = ["M02", "M10", "M11", "M12"];

const app = document.getElementById("app");
const auth = firebase.auth();
const db = firebase.firestore();
const fx = firebase.functions();

const qs = new URLSearchParams(location.search);
const organizerMode = qs.get("organizer") === "1" || qs.get("org") === "1";
const tokenFromUrl = qs.get("t");
const locationFromUrl = qs.get("loc");
const call = name => fx.httpsCallable(name);

function displayAgentCode(agencyId, value) {
  const raw = String(value == null ? "" : value).trim().toUpperCase();
  const agency = String(agencyId || "").trim().toUpperCase();
  if (agency === "SIS") {
    const match = raw.match(/^0*(\d+)$/);
    if (match) return String(Number(match[1])).padStart(3, "0");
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
let currentSession = null;
let currentPlayerSessionId = "";
let currentPlayerId = "";
let organizerSettings = null;
let currentAgencyMissions = {};
let currentScores = {};
let currentNotifications = [];
let missionFeedback = null;
let playerUnsubs = [];
let organizerUnsubs = [];
let playerTimer = null;
let organizerTimer = null;
let booting = false;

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
    COMPLETE: "ACCOMPLIE"
  })[status] || status || "INCONNU";
}

function statusClass(status) {
  if (status === "COMPLETE" || status === "RUNNING") return "live";
  if (status === "PAUSED") return "paused";
  if (status === "FINISHED") return "finished";
  if (status === "AVAILABLE") return "available";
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
  let end = Date.now();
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

function playerTerminalUrl(token = activeAgentToken) {
  return `${location.origin}${location.pathname}?t=${encodeURIComponent(token)}`;
}

function missionStatusForPlayer(player, missionId) {
  const state = player && player.missions && player.missions[missionId];
  if (state && state.status) return String(state.status).toUpperCase();
  if (player && Array.isArray(player.completedMissionIds) && player.completedMissionIds.includes(missionId)) return "COMPLETE";
  if (player && Array.isArray(player.activeMissionIds) && player.activeMissionIds.includes(missionId)) return "ACTIVE";
  return missionId === "M01" ? "ACTIVE" : "LOCKED";
}

function agencyMissionState(missionId) {
  const state = currentAgencyMissions[missionId] || {};
  if (missionId === "M11" && state.status !== "COMPLETE") {
    const activationMs = Number(state.activationMinutes || MISSION_META.M11.activationMinutes) * 60 * 1000;
    if (currentSession && currentSession.startedAt && elapsedMs(currentSession) >= activationMs) {
      return { ...state, status: state.scanned ? "ACTIVE" : "AVAILABLE" };
    }
  }
  return state;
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

function lockReason(missionId) {
  const meta = MISSION_META[missionId] || {};
  if (missionId === "M11") {
    if (!currentSession || !currentSession.startedAt) return "L'horloge de partie n'est pas encore lancée.";
    const target = Number(meta.activationMinutes || 55) * 60 * 1000;
    const remaining = Math.max(0, target - elapsedMs(currentSession));
    return `Flash attendu à T+${meta.activationMinutes || 55} min · environ ${Math.max(1, Math.ceil(remaining / 60000))} min restantes.`;
  }
  const prereq = Array.isArray(meta.prerequisite)
    ? meta.prerequisite.filter(Boolean).join(", ")
    : meta.prerequisite;
  if (prereq) return `Terminez d'abord ${prereq}.`;
  return "Mission non disponible pour le moment.";
}

function missionActionHtml(missionId, status, state) {
  if (status === "COMPLETE") {
    return `<div class="notice success compact">OBJECTIF VALIDÉ</div>`;
  }

  if (status === "LOCKED") {
    return `<p class="muted compact-text">${esc(lockReason(missionId))}</p>`;
  }

  if (status === "AVAILABLE" && PERSONAL_IDS.includes(missionId) && missionId !== "M01") {
    return `<button class="button primary mission-action" data-action="accept" data-mission="${missionId}">ACCEPTER LA MISSION</button>`;
  }

  if (status !== "ACTIVE") return "";

  if (missionId === "M01") {
    return `
      <div class="mission-form">
        <input class="input compact-input" id="familyTarget" placeholder="Code du collègue rencontré" autocomplete="off" autocapitalize="characters">
        <button class="button primary mission-action" data-action="family-contact">AUTHENTIFIER</button>
      </div>
    `;
  }

  if (missionId === "M07") {
    return `
      <div class="mission-form">
        <input class="input compact-input" id="foreignTarget" placeholder="Code de l'agent étranger" autocomplete="off" autocapitalize="characters">
        <button class="button primary mission-action" data-action="foreign-request">ENVOYER LA DEMANDE</button>
      </div>
    `;
  }

  if (["M08", "M09"].includes(missionId)) {
    return `
      <div class="mission-form">
        <input class="input compact-input" id="intel-${missionId}" placeholder="Mot de code" autocomplete="off" autocapitalize="characters">
        <button class="button primary mission-action" data-action="submit-intel" data-mission="${missionId}">TRANSMETTRE</button>
      </div>
    `;
  }

  if (["M04", "M06"].includes(missionId) && state && state.lastLocation) {
    const prompt = missionId === "M06" ? "Ville décodée" : "Code relevé sur le document";
    return `
      <div class="mission-form">
        ${missionId === "M06" ? `<div class="transmission">2 · 5 · 18 · 12 · 9 · 14</div><div class="decoder">1=A · 2=B · … · 26=Z</div>` : ""}
        <input class="input compact-input" id="answer-${missionId}" placeholder="${prompt}" autocomplete="off" autocapitalize="characters">
        <button class="button primary mission-action" data-action="submit-answer" data-mission="${missionId}">TRANSMETTRE</button>
      </div>
    `;
  }

  if (missionId === "M05") {
    const index = Number(state && state.progressIndex || 0);
    const route = Array.isArray(MISSION_META.M05.route) && MISSION_META.M05.route.length
      ? MISSION_META.M05.route
      : ["D02", "D05", "D04"];
    return `<div class="notice compact">PROCHAIN RELAIS · <strong>${esc(route[index] || "ROUTE TERMINÉE")}</strong></div>`;
  }

  return `<p class="muted compact-text">Suivez les instructions et utilisez les QR de terrain.</p>`;
}

function agencyMissionActionHtml(missionId, status, state) {
  if (status === "COMPLETE") return `<div class="notice success compact">OPÉRATION D'AGENCE ACCOMPLIE</div>`;
  if (status === "LOCKED") return `<p class="muted compact-text">${esc(lockReason(missionId))}</p>`;

  if (missionId === "M11") {
    if (status === "AVAILABLE") {
      const loc = MISSION_META.M11.locationId || "D03";
      return `<div class="notice compact">FLASH DISPONIBLE · rendez-vous au point <strong>${esc(loc)}</strong>.</div>`;
    }
    if (status === "ACTIVE" && state && state.scanned) {
      return `
        <div class="mission-form">
          <div class="transmission">${esc(MISSION_META.M11.transmission || "FLASH // RENDEZ-VOUS 22:50 // CONFIRMÉ // 22:50 // FIN")}</div>
          <input class="input compact-input" id="answer-M11" placeholder="HH:MM" inputmode="numeric">
          <button class="button primary mission-action" data-action="submit-answer" data-mission="M11">TRANSMETTRE L'HEURE</button>
        </div>
      `;
    }
  }

  if (missionId === "M12" && status === "ACTIVE") {
    return `
      <div class="checkmate-grid">
        <input class="input compact-input" id="check-target" placeholder="CIBLE">
        <input class="input compact-input" id="check-location" placeholder="LIEU">
        <input class="input compact-input" id="check-time" placeholder="HEURE · HH:MM">
        <input class="input compact-input" id="check-code" placeholder="CODE">
      </div>
      <button class="button primary mission-action" data-action="checkmate">TRANSMETTRE CHECKMATE</button>
    `;
  }

  if (missionId === "M10" && status === "ACTIVE") {
    const locationId = MISSION_META.M10.locationId || "D01";
    const seconds = Number(MISSION_META.M10.windowSeconds || 120);
    const required = Number(MISSION_META.M10.requiredParticipants || 3);
    return `<div class="notice compact">Coordonnez <strong>${required} agents</strong> de votre agence puis scannez <strong>${esc(locationId)}</strong>. Fenêtre : ${esc(seconds)} secondes.</div>`;
  }

  return "";
}

function missionCard(missionId, status, state, agency = false) {
  const meta = MISSION_META[missionId];
  const progress = missionProgressText(missionId, state);
  const visual = meta.imageUrl || APP_META.defaultMissionImageUrl || "";
  return `
    <article class="mission-card status-${status.toLowerCase()}" data-mission-card="${missionId}" data-status="${status}">
      ${visual ? `<img class="mission-image" src="${esc(visual)}" alt="" onerror="this.remove()">` : ""}
      <div class="mission-card-inner">
      <div class="mission-head">
        <div>
          <div class="eyebrow">${agency ? "MISSION D'AGENCE" : "MISSION PERSONNELLE"} // ${missionId}</div>
          <h3>${esc(meta.icon)} ${esc(meta.name)}</h3>
        </div>
        <span class="badge ${statusClass(status)}">${esc(statusLabel(status))}</span>
      </div>
      <p>${esc(meta.instruction)}</p>
      <div class="badges compact-badges">
        <span class="badge">+${Number(meta.points)} PTS ${agency ? "AGENCE" : ""}</span>
        ${progress ? `<span class="badge">${esc(progress)}</span>` : ""}
      </div>
      ${agency ? agencyMissionActionHtml(missionId, status, state) : missionActionHtml(missionId, status, state)}
      </div>
    </article>
  `;
}

function renderMissionBoard() {
  const box = document.getElementById("missionBoard");
  if (!box || !currentPlayer) return;

  const personal = PERSONAL_IDS
    .filter(id => MISSION_META[id] && MISSION_META[id].enabled !== false)
    .map(id => {
      const state = currentPlayer.missions && currentPlayer.missions[id] ? currentPlayer.missions[id] : {};
      return missionCard(id, missionStatusForPlayer(currentPlayer, id), state, false);
    }).join("");

  const agency = AGENCY_IDS
    .filter(id => MISSION_META[id] && MISSION_META[id].enabled !== false)
    .map(id => {
    const state = agencyMissionState(id);
    const status = String(state.status || (id === "M02" ? "ACTIVE" : "LOCKED")).toUpperCase();
    return missionCard(id, status, state, true);
  }).join("");

  box.innerHTML = `
    <div class="mission-section-title">MISSIONS PERSONNELLES</div>
    <div class="mission-grid">${personal}</div>
    <div class="mission-section-title agency-title">OPÉRATIONS D'AGENCE</div>
    <div class="mission-grid">${agency}</div>
    <div id="missionMessage">${missionFeedback ? `<div class="notice ${esc(missionFeedback.type || "")}">${esc(missionFeedback.text || "")}</div>` : ""}</div>
  `;
}

function renderIntel() {
  const box = document.getElementById("acquiredIntel");
  if (!box || !currentPlayer) return;
  const intel = Array.isArray(currentPlayer.acquiredIntel) ? currentPlayer.acquiredIntel : [];
  box.innerHTML = intel.length
    ? intel.map(item => `
        <div class="intel-line">
          <span class="eyebrow">${esc(item.category || "INTEL")}</span>
          <strong>${esc(item.value || "")}</strong>
          <span class="muted">${esc(item.sourceMission || "")}</span>
        </div>
      `).join("")
    : `<p class="muted">Aucun renseignement supplémentaire acquis pour le moment.</p>`;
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

function renderNotifications() {
  const box = document.getElementById("notifications");
  if (!box) return;
  const pending = currentNotifications.filter(row => row.status === "PENDING" && row.type === "M07_REQUEST");
  box.innerHTML = pending.length
    ? pending.map(row => `
        <div class="notice alert-card">
          <strong>AUTHENTIFICATION ÉTRANGÈRE</strong><br>
          Agent ${esc(row.fromCode)} · ${esc(row.fromAgency || "")}
          <button class="button primary notification-action" data-contact="${esc(row.contactId)}">CONFIRMER LE CONTACT</button>
        </div>
      `).join("")
    : `<p class="muted">Aucune demande d'authentification en attente.</p>`;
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
  });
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

function missionSpecificSettings(m) {
  const id = m.id;
  const parts = [];
  if (id === "M01") parts.push(settingField("Contacts requis", `mission-${id}-requiredContacts`, m.requiredContacts || 2, "number"));
  if (["M03", "M04", "M06", "M10", "M11"].includes(id)) parts.push(settingField("Lieu / QR", `mission-${id}-locationId`, m.locationId || ""));
  if (["M04", "M06", "M08", "M09", "M11"].includes(id)) parts.push(settingField("Réponse attendue", `mission-${id}-answer`, m.answer || ""));
  if (["M04", "M06", "M11"].includes(id)) parts.push(settingField("Question affichée", `mission-${id}-answerPrompt`, m.answerPrompt || ""));
  if (id === "M05") parts.push(settingField("Route (séparée par >)", `mission-${id}-route`, (m.route || []).join(" > ")));
  if (id === "M10") {
    parts.push(settingField("Participants requis", `mission-${id}-requiredParticipants`, m.requiredParticipants || 3, "number"));
    parts.push(settingField("Fenêtre (secondes)", `mission-${id}-windowSeconds`, m.windowSeconds || 120, "number"));
  }
  if (id === "M11") parts.push(settingField("Activation T+ (minutes)", `mission-${id}-activationMinutes`, m.activationMinutes ?? 55, "number"));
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
        ${settingField("Missions personnelles actives max", "cfg-maxActive", cfg.maxActivePersonalMissions || 3, "number")}
        ${settingField("Logo général · URL", "cfg-gameLogoUrl", cfg.gameLogoUrl || "")}
        ${settingField("Fond général · URL", "cfg-homeBackgroundUrl", cfg.homeBackgroundUrl || "")}
        ${settingField("Image mission par défaut · URL", "cfg-defaultMissionImageUrl", cfg.defaultMissionImageUrl || "")}
      </div>
      <button class="button primary" data-save-config>ENREGISTRER LE GÉNÉRAL</button>
      <p class="muted admin-help">Le nombre maximum de missions actives est figé dans chaque nouvelle session lors de sa création.</p>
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
            ${settingField("Points agence", `mission-${m.id}-pointsAgency`, m.pointsAgency || 0, "number")}
            ${m.scope === "PERSONAL" ? settingField("Prérequis (M01,M03…)", `mission-${m.id}-prerequisite`, (m.prerequisite || []).join(",")) : ""}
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
        maxActivePersonalMissions: Number(value("cfg-maxActive")),
        gameLogoUrl: value("cfg-gameLogoUrl"),
        homeBackgroundUrl: value("cfg-homeBackgroundUrl"),
        defaultMissionImageUrl: value("cfg-defaultMissionImageUrl")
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
          prerequisite: value(`mission-${id}-prerequisite`),
          enabled: checked(`mission-${id}-enabled`)
        };
        if (id === "M01") payload.requiredContacts = Number(value(`mission-${id}-requiredContacts`) || 2);
        if (["M03", "M04", "M06", "M10", "M11"].includes(id)) payload.locationId = value(`mission-${id}-locationId`);
        if (["M04", "M06", "M08", "M09", "M11"].includes(id)) payload.answer = value(`mission-${id}-answer`);
        if (["M04", "M06", "M11"].includes(id)) payload.answerPrompt = value(`mission-${id}-answerPrompt`);
        if (id === "M05") payload.route = value(`mission-${id}-route`);
        if (id === "M10") {
          payload.requiredParticipants = Number(value(`mission-${id}-requiredParticipants`) || 3);
          payload.windowSeconds = Number(value(`mission-${id}-windowSeconds`) || 120);
        }
        if (id === "M11") payload.activationMinutes = Number(value(`mission-${id}-activationMinutes`) || 0);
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
            <p class="muted">12 à 120 joueurs. Les cartes sont sélectionnées dans l'ordre stable de chaque agence.</p>
            <input id="count" class="input" type="number" min="12" max="120" value="40">
            <div id="preview">${distributionHtml({ SIS: 10, CIA: 10, KGB: 10, SDECE: 10 })}</div>
            <button id="create" class="button primary full">Créer / relancer une partie</button>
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
          <div class="eyebrow">Préparation matérielle</div>
          <h2>Cartes à distribuer</h2>
          <div id="cards" class="cards-list">Aucune session.</div>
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

  document.getElementById("create").onclick = async () => {
    const count = Number(countInput.value);
    const minPlayers = Number(organizerSettings && organizerSettings.config && organizerSettings.config.minPlayers || 12);
    const maxPlayers = Number(organizerSettings && organizerSettings.config && organizerSettings.config.maxPlayers || 120);
    if (!Number.isInteger(count) || count < minPlayers || count > maxPlayers) {
      document.getElementById("orgMessage").innerHTML = `<div class="notice error">Le nombre de joueurs doit être compris entre ${esc(minPlayers)} et ${esc(maxPlayers)}.</div>`;
      return;
    }
    if (!confirm(`Créer une nouvelle partie pour ${count} joueurs ?\n\nLa session actuelle restera dans l'historique.`)) return;
    try {
      const result = await call("createSession")({ playerCount: count });
      document.getElementById("orgMessage").innerHTML = `<div class="notice">Session ${esc(result.data.sessionId)} créée pour ${count} joueurs.</div>`;
    } catch (error) {
      document.getElementById("orgMessage").innerHTML = `<div class="notice error">${esc(errorText(error))}</div>`;
    }
  };

  async function sessionAction(name, message) {
    try {
      await call(name)({});
      document.getElementById("orgMessage").innerHTML = `<div class="notice success">${esc(message)}</div>`;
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

  loadOrganizerSettings();

  const runtimeUnsub = db.collection("runtime").doc("active").onSnapshot(snap => {
    if (!snap.exists) {
      document.getElementById("sessionBadges").innerHTML = `<span class="badge">Aucune session</span>`;
      return;
    }
    const runtime = snap.data();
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
    document.getElementById("stop").hidden = !["RUNNING", "PAUSED"].includes(status);
    document.getElementById("sessionState").innerHTML = `${distributionHtml(runtime.distribution)}<p class="muted">Session : <strong>${esc(runtime.sessionId)}</strong></p><p><strong>État : ${esc(statusLabel(status))}</strong></p>`;
    attachOrganizerSession(runtime.sessionId);
  });

  organizerUnsubs.push(runtimeUnsub);
}

let currentOrgSessionId = null;
let currentOrgSessionUnsubs = [];

function attachOrganizerSession(sessionId) {
  if (currentOrgSessionId === sessionId) return;
  currentOrgSessionUnsubs.forEach(fn => { try { fn(); } catch (_) {} });
  currentOrgSessionUnsubs = [];
  currentOrgSessionId = sessionId;

  const scoreMap = {};
  currentOrgSessionUnsubs.push(
    db.collection("sessions").doc(sessionId).collection("scores").onSnapshot(snap => {
      snap.forEach(doc => scoreMap[doc.id] = doc.data());
      const box = document.getElementById("scores");
      if (box) box.innerHTML = scoresHtml(scoreMap);
    })
  );

  currentOrgSessionUnsubs.push(
    db.collection("sessions").doc(sessionId).collection("players").onSnapshot(snap => {
      const byAgency = {};
      AGENCIES.forEach(id => byAgency[id] = []);
      snap.forEach(doc => {
        const row = doc.data();
        if (byAgency[row.agencyId]) byAgency[row.agencyId].push(displayAgentCode(row.agencyId, row.agentCode));
      });
      AGENCIES.forEach(id => byAgency[id].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true })));
      const box = document.getElementById("cards");
      if (box) box.innerHTML = AGENCIES.map(id => `<div><strong style="color:${COLORS[id]}">${id}</strong> · ${byAgency[id].map(esc).join(" · ") || "—"}</div>`).join("");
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
  await signInPlayer();

  let token = tokenFromUrl || localStorage.getItem("SPY_AGENT_TOKEN") || "";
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
      await renderLocation(sessionId, playerId, player, locationFromUrl);
    } else {
      renderPlayerTerminal(sessionId, playerId, player);
    }
  } catch (error) {
    renderPlayerError(errorText(error));
  }
}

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

function renderPlayerTerminal(sessionId, playerId, initialPlayer) {
  currentPlayerSessionId = sessionId;
  currentPlayerId = playerId;
  currentPlayer = initialPlayer;
  currentSession = null;
  currentAgencyMissions = {};
  currentScores = {};
  currentNotifications = [];
  applyPlayerVisuals(initialPlayer);

  app.innerHTML = `
    <div class="shell player-shell">
      <div class="wrap player-wrap">
        <section class="hero">
          <div class="eyebrow" id="playerBrand">${esc(APP_META.productName.toUpperCase())} // ${esc(APP_META.era)}</div>
          ${initialPlayer.agencyLogoUrl
            ? `<div class="agency-mark"><img src="${esc(initialPlayer.agencyLogoUrl)}" alt="${esc(initialPlayer.agencyId)}" onerror="this.parentElement.textContent='${esc(initialPlayer.agencyId)}'"></div>`
            : `<div class="agency-mark">${esc(initialPlayer.agencyId)}</div>`}
          <div class="eyebrow">AGENCE</div>
          <h1>${esc(initialPlayer.agencyId)}</h1>
          <div class="agent-code">AGENT ${esc(displayAgentCode(initialPlayer.agencyId, initialPlayer.agentCode))}</div>
          <div class="badges">
            <span class="badge">Session ${esc(sessionId)}</span>
            <span id="playerSessionStatus" class="badge">…</span>
            <span class="badge">T+ <strong id="playerTimer">00:00</strong></span>
          </div>
        </section>

        <div data-panel="terminal">
          <div class="grid two">
            <section class="card">
              <div class="eyebrow">Votre score</div>
              <div id="myScore" class="secret-value">${Number(initialPlayer.score || 0)}</div>
            </section>
            <section class="card secret">
              <div class="eyebrow">Votre renseignement confidentiel</div>
              <div class="secret-value intel-secret">${esc(initialPlayer.secretIntelValue)}</div>
              <p class="muted">N'en révélez la valeur qu'au moment opportun.</p>
            </section>
          </div>

          <section class="card">
            <div class="eyebrow">Protocole de reconnaissance</div>
            <h2>Votre signature d'agence</h2>
            <div id="recognitionProtocol" class="protocol"></div>
          </section>

          <section class="card">
            <div class="eyebrow">Renseignements acquis</div>
            <h2>Dossier personnel / agence</h2>
            <div id="acquiredIntel"></div>
          </section>

          <section class="card">
            <div class="eyebrow">Alertes opérationnelles</div>
            <h2>Demandes entrantes</h2>
            <div id="notifications"></div>
          </section>

          <section class="card">
            <div class="eyebrow">Données interceptées</div>
            <h2>Rapport de force</h2>
            <div id="playerScores">${scoresHtml({}, initialPlayer.agencyId)}</div>
          </section>
        </div>

        <div data-panel="missions" hidden>
          <section class="card mission-board-card">
            <div class="eyebrow">Briefing opérationnel</div>
            <h2>Tableau des missions</h2>
            <p class="muted">Maximum <span id="maxActiveMissionCount">3</span> missions personnelles actives simultanément. Les opérations d'agence sont automatiques.</p>
            <div id="missionBoard"></div>
          </section>
        </div>

        <div data-panel="rules" hidden>
          <section class="card">
            <div class="eyebrow">Règles du terrain</div>
            <h2>Le numérique valide. Les joueurs créent l'histoire.</h2>
            <div class="rules-copy">
              <p>Gardez votre terminal avec vous, mais utilisez-le comme outil de validation : le cœur du jeu reste la rencontre, la négociation et le bluff.</p>
              <p>Votre renseignement confidentiel peut être échangé, gardé secret ou utilisé comme monnaie de négociation. Rien ne vous oblige à dire la vérité.</p>
              <p>Les missions personnelles rapportent des points à votre dossier et à votre agence. Les missions collectives ajoutent directement un bonus d'agence.</p>
              <p>Une partie mise en pause bloque les validations et fige le temps de jeu.</p>
            </div>
          </section>
        </div>
      </div>

      <nav class="bottom-nav">
        <button data-tab="terminal" class="active">TERMINAL</button>
        <button data-tab="missions">MISSIONS</button>
        <button data-tab="rules">RÈGLES</button>
      </nav>
    </div>
  `;

  document.querySelectorAll(".bottom-nav button").forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });

  document.getElementById("missionBoard").onclick = handleMissionAction;
  document.getElementById("notifications").onclick = handleNotificationAction;

  renderProtocol();
  renderIntel();
  renderNotifications();
  renderMissionBoard();

  const sessionRef = db.collection("sessions").doc(sessionId);
  const playerRef = sessionRef.collection("players").doc(playerId);

  playerUnsubs.push(
    sessionRef.collection("public").doc("appConfig").onSnapshot(snap => {
      if (!snap.exists) return;
      applyAppConfig(snap.data() || {});
      applyPlayerVisuals(currentPlayer);
      const maxActive = document.getElementById("maxActiveMissionCount");
      if (maxActive) maxActive.textContent = Number((snap.data() || {}).maxActivePersonalMissions || 3);
    })
  );

  playerUnsubs.push(
    sessionRef.collection("public").doc("missionMeta").onSnapshot(snap => {
      if (!snap.exists) return;
      const data = snap.data() || {};
      applyMissionMeta(data.missions || {});
      renderMissionBoard();
    })
  );

  playerUnsubs.push(playerRef.onSnapshot(snap => {
    if (!snap.exists) return;
    currentPlayer = snap.data();
    applyPlayerVisuals(currentPlayer);
    updatePlayerHeader();
    renderProtocol();
    renderIntel();
    renderMissionBoard();
  }));

  playerUnsubs.push(sessionRef.onSnapshot(snap => {
    if (!snap.exists) return;
    currentSession = snap.data();
    const maxActive = document.getElementById("maxActiveMissionCount");
    if (maxActive) maxActive.textContent = Number(currentSession.maxActivePersonalMissions || 3);
    updatePlayerHeader();
    renderMissionBoard();
  }));

  playerUnsubs.push(sessionRef.collection("scores").onSnapshot(snap => {
    currentScores = {};
    snap.forEach(doc => currentScores[doc.id] = doc.data());
    const box = document.getElementById("playerScores");
    if (box) box.innerHTML = scoresHtml(currentScores, currentPlayer.agencyId);
  }));

  playerUnsubs.push(sessionRef.collection("agencyMissions").where("agencyId", "==", initialPlayer.agencyId).onSnapshot(snap => {
    currentAgencyMissions = {};
    snap.forEach(doc => {
      const row = doc.data();
      currentAgencyMissions[row.missionId] = row;
    });
    renderMissionBoard();
  }));

  playerUnsubs.push(playerRef.collection("notifications").onSnapshot(snap => {
    currentNotifications = [];
    snap.forEach(doc => currentNotifications.push({ id: doc.id, ...doc.data() }));
    renderNotifications();
  }));

  playerTimer = setInterval(() => {
    updatePlayerHeader();
    refreshTimedMissionCard();
  }, 1000);
}

function missionMessage(text, type = "") {
  missionFeedback = { text, type };
  const box = document.getElementById("missionMessage");
  if (box) box.innerHTML = `<div class="notice ${esc(type)}">${esc(text)}</div>`;
}

function refreshTimedMissionCard() {
  const card = document.querySelector('[data-mission-card="M11"]');
  if (!card) return;
  const state = agencyMissionState("M11");
  const status = String(state.status || "LOCKED").toUpperCase();
  if (card.dataset.status !== status) {
    card.outerHTML = missionCard("M11", status, state, true);
  }
}

async function handleMissionAction(event) {
  const button = event.target.closest("[data-action]");
  if (!button || !currentPlayer) return;
  const action = button.dataset.action;
  const missionId = button.dataset.mission || "";
  const sessionId = currentPlayerSessionId;
  const playerId = currentPlayerId;

  button.disabled = true;
  try {
    if (action === "accept") {
      await call("acceptMission")({ sessionId, playerId, missionId });
      missionMessage(`${MISSION_META[missionId].name} est maintenant EN COURS.`, "success");
    } else if (action === "family-contact") {
      const input = document.getElementById("familyTarget");
      const targetCode = displayAgentCode(
        currentPlayer.agencyId,
        String(input && input.value || "").trim()
      );
      const response = await call("submitFamilyContact")({ sessionId, playerId, targetCode });
      missionMessage(response.data.message || "Contact enregistré.", response.data.status === "CONFIRMED" ? "success" : "");
      if (input) input.value = "";
    } else if (action === "foreign-request") {
      const input = document.getElementById("foreignTarget");
      const targetCode = String(input && input.value || "").trim().toUpperCase();
      const response = await call("requestForeignContact")({ sessionId, playerId, targetCode });
      missionMessage(response.data.message || "Demande envoyée.", response.data.status === "CONFIRMED" ? "success" : "");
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
  if (!button) return;
  const sessionId = currentPlayerSessionId;
  const playerId = currentPlayerId;
  button.disabled = true;
  try {
    const response = await call("confirmForeignContact")({
      sessionId,
      playerId,
      contactId: button.dataset.contact
    });
    missionMessage(response.data.message || "Contact confirmé.", "success");
  } catch (error) {
    missionMessage(errorText(error), "error");
  } finally {
    button.disabled = false;
  }
}

async function renderLocation(sessionId, playerId, player, locationId) {
  currentPlayer = player;
  applyPlayerVisuals(player);
  renderLoading(`Connexion au point ${locationId}…`);
  try {
    const result = await call("scanLocation")({ sessionId, playerId, locationId });
    renderOperationScreen(sessionId, playerId, player, result.data.location || {}, result.data.operation || {});
  } catch (error) {
    renderPlayerError(errorText(error));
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

        ${operation.canAcceptMissionId ? `<button id="operationAccept" class="button primary full">ACCEPTER ${esc(operation.canAcceptMissionId)}</button>` : ""}
        <a class="button link-button full" href="${playerTerminalUrl()}">RETOURNER AU TERMINAL</a>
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

  const accept = document.getElementById("operationAccept");
  if (accept) {
    accept.onclick = async () => {
      accept.disabled = true;
      try {
        await call("acceptMission")({ sessionId, playerId, missionId: operation.canAcceptMissionId });
        renderOperationScreen(sessionId, playerId, player, loc, {
          ...operation,
          canAcceptMissionId: "",
          stateLabel: "MISSION ACCEPTÉE",
          message: "Mission activée.",
          instruction: "Rescannez ce QR pour poursuivre immédiatement.",
          tone: "success"
        }, "Mission acceptée.");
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
