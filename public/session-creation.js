/* New session only: no QR generation/installation, migration or live-mode toggle. */
(function (root) {
  "use strict";
  const MODES = { LEGACY: "Historique — QR existants", EXPLICIT: "Test — inscriptions souples, QR existants", SECURE: "Test — inscriptions souples et QR sécurisés" };
  const definite = error => ["invalid-argument", "permission-denied", "unauthenticated", "failed-precondition", "already-exists", "not-found", "resource-exhausted"].includes(String(error?.code || "").split("/").pop());
  function mount({ host, createButton, countInput, routeInput, call, getIdentity, onCreated = () => {} }) {
    if (!host || !createButton || document.getElementById("sessionCreationMode")) return null;
    const identity = { ...getIdentity() };
    const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n; };
    const panel = el("div"); panel.id = "sessionCreationMode";
    const field = (id, text, tag = "input") => { const label = el("label", text), node = el(tag); label.htmlFor = id; node.id = id; node.className = "input"; label.appendChild(node); panel.appendChild(label); return node; };
    const refresh = el("button", "VÉRIFIER LES MODES ET JEUX DISPONIBLES"); refresh.type = "button"; refresh.id = "newSessionRefresh"; refresh.className = "button"; panel.appendChild(refresh);
    const mode = field("newSessionMode", "Mode de la nouvelle partie", "select");
    for (const [value, label] of Object.entries(MODES)) { const option = el("option", label); option.value = value; mode.appendChild(option); } mode.value = "LEGACY";
    const preset = field("newSessionClassicPreset", "Patch Classic V3 (nouvelle session de recette)", "select");
    for(const [value,label] of [["","Anciennes règles"],["CLASSIC","Classic complet V3 — 150 min"],["GRAND_GROUPE_120","Grand Groupe V3 — 120 min, quorum 80 %, expérimental"]]) {const o=el("option",label);o.value=value;preset.appendChild(o);}preset.value="";
    const formatMinutes=field("newSessionMinutes","Durée totale indicative, briefing compris","select");
    for(const [value,label] of [["","Durée du format choisi"],["90","90 minutes"],["120","120 minutes"],["150","150 minutes"]]){const o=el("option",label);o.value=value;formatMinutes.appendChild(o);}formatMinutes.value="";
    const quorum=field("newSessionQuorum","Quorum Rendezvous","select");
    for(const [value,label] of [["","Règle du format choisi"],["1","100 % de l'effectif éligible"],["0.8","80 % — expérimental"]]){const o=el("option",label);o.value=value;quorum.appendChild(o);}quorum.value="";
    const optionalMissions=["M03","M13","M07","M14","M05"].map(id=>{const n=field("newSessionInclude"+id,"Inclure "+id);n.type="checkbox";n.className="";n.checked=true;return n;});
    const cells = field("newSessionFlashCells", "Tester Flash en cellules — expérimental");cells.type="checkbox";cells.className="";
    const capacity = field("newSessionCapacity", "Capacité maximale d'inscriptions (mode de test)"); capacity.type = "number"; capacity.min = "12"; capacity.max = "120"; capacity.value = "120";
    const qr = field("newSessionQrSet", "Jeu de QR installé pour cette nouvelle partie", "select");
    const ack = field("newSessionTestAck", "Je prépare une session de test, pas un événement avant la recette complète."); ack.type = "checkbox"; ack.className = "";
    const paper = field("newSessionQrAck", "J'ai vérifié que les QR imprimés correspondent au jeu choisi."); paper.type = "checkbox"; paper.className = "";
    const letters = field("newSessionCheckmateLetters", "Activer le nouveau Checkmate par lettres (remplace les quatre anciennes réponses)."); letters.type = "checkbox"; letters.className = ""; letters.checked = false;
    const letterPolicy = field("newSessionLetterPolicy", "Condition de remise de la lettre", "select");
    for (const [value, label] of [["", "Choisir explicitement…"], ["TREATED", "Parcours traité : échecs et abandons admis, Family Reunion réussie"], ["SUCCESS_ONLY", "Toutes les missions réussies — un échec peut bloquer le final"]]) { const option = el("option", label); option.value = value; letterPolicy.appendChild(option); }
    letterPolicy.value = "";
    const info = el("p", "Course Express en mode de test : deux destinations précises attribuées aléatoirement par agent, dans un ordre libre. Aucun mode d'une partie existante ne sera modifié. Une partie préparée, en cours ou en pause doit d'abord être terminée explicitement."); info.className = "muted"; panel.appendChild(info);
    const status = el("p", "Vérification automatique de la partie en cours…"); status.id = "newSessionStatus"; status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite"); panel.appendChild(status); host.appendChild(panel);
    let options = null, pending = null, busy = false, disposed = false, generation = 0, completed = false;
    const all = [refresh, mode, capacity, qr, ack, paper, createButton, letters, letterPolicy, preset, cells, formatMinutes, quorum, ...optionalMissions];
    function alive() {
      const current = getIdentity();
      if (disposed) return false;
      if (!identity.uid || current.uid !== identity.uid || current.projectId !== identity.projectId) { dispose(); return false; }
      return true;
    }
    function qrOptions(rows = []) {
      qr.replaceChildren(); const placeholder = el("option", "Choisir un jeu installé…"); placeholder.value = ""; qr.appendChild(placeholder);
      for (const row of rows) { const option = el("option", `${row.setId} — ${row.locationCount} lieux`); option.value = row.setId; qr.appendChild(option); } qr.value = "";
    }
    function controls() {
      if (disposed) { all.forEach(n => { n.disabled = true; }); return; }
      const experimental = mode.value !== "LEGACY", secure = mode.value === "SECURE";
      preset.parentElement.hidden=cells.parentElement.hidden=!experimental;
      preset.disabled=cells.disabled=busy||!!pending;
      for(const field of [formatMinutes,quorum,...optionalMissions]){field.parentElement.hidden=!experimental||!preset.value;field.disabled=busy||!!pending;}

      letters.parentElement.hidden = !experimental; letterPolicy.parentElement.hidden = !experimental || !letters.checked;
      letters.disabled = letterPolicy.disabled = busy || !!pending || !options || !options.current.canCreate;
      capacity.parentElement.hidden = !experimental; ack.parentElement.hidden = !experimental;
      qr.parentElement.hidden = !secure; paper.parentElement.hidden = !secure;
      refresh.disabled = busy || !!pending;
      mode.disabled = busy || !!pending || !options || !options.current.canCreate;
      capacity.disabled = busy || !!pending || !options;
      qr.disabled = busy || !!pending || !options;
      ack.disabled = paper.disabled = busy || !!pending;
      const canChoose = options?.current.canCreate && MODES[mode.value] && (!experimental || ack.checked) &&
        (!secure || (paper.checked && options.qrSets.some(row => row.setId === qr.value)));
      createButton.disabled = busy || completed || (!pending && !canChoose);
      createButton.textContent = pending ? "RÉESSAYER LA MÊME CRÉATION" : "CRÉER UNE NOUVELLE PARTIE";
    }
    function changed() { if (!alive() || pending) return; ack.checked = false; paper.checked = false; controls(); }
    mode.onchange = changed;
    preset.onchange = controls;
    letters.onchange = letterPolicy.onchange = changed;
    qr.onchange = () => { paper.checked = false; controls(); };
    ack.onchange = paper.onchange = capacity.oninput = controls;
    refresh.onclick = async () => {
      if (!alive() || refresh.disabled) return;
      const ticket = ++generation; busy = true; options = null; completed = false; ack.checked = paper.checked = false; qrOptions(); controls();
      status.textContent = "Vérification de la partie en cours et des modes disponibles…";
      try {
        const response = await call("getNewSessionOptions")({});
        if (!alive() || ticket !== generation) return;
        const data = response.data;
        if (!data?.ok || data.projectId !== identity.projectId || !data.current || typeof data.current.canCreate !== "boolean" || !Array.isArray(data.qrSets) ||
            !Number.isSafeInteger(data.minPlayers) || !Number.isSafeInteger(data.maxPlayers)) throw new Error("Invalid options");
        options = data; capacity.max = String(data.maxPlayers); capacity.value = String(data.maxPlayers);
        countInput.min = String(data.minPlayers); countInput.max = String(data.maxPlayers); qrOptions(data.qrSets);
        status.textContent = data.current.canCreate
          ? `Projet ${data.projectId}. ${data.qrSets.length} jeu(x) de QR compatible(s). Choisissez le mode ; les anciennes parties restent dans l'historique.`
          : `Création bloquée : session ${data.current.sessionId} (${data.current.status}). Utilisez Stop / Terminer avant d'en préparer une autre.`;
      } catch (_) { if (alive() && ticket === generation) status.textContent = "Options indisponibles ou session incohérente. Aucun mode ni aucune partie n'a été modifié. Actualisez après vérification."; }
      finally { if (ticket === generation) { busy = false; controls(); } }
    };
    createButton.onclick = async () => {
      if (!alive() || createButton.disabled) return;
      if (!pending) {
        const playerCount = Number(countInput.value), randomMissionCount = Number(routeInput.value), max = Number(capacity.value);
        if (!Number.isSafeInteger(playerCount) || playerCount < options.minPlayers || playerCount > options.maxPlayers ||
            !Number.isSafeInteger(randomMissionCount) || randomMissionCount < 0 || randomMissionCount > 10 ||
            (mode.value !== "LEGACY" && (!Number.isSafeInteger(max) || max < playerCount || max > options.maxPlayers))) {
          status.textContent = "Vérifiez l'effectif prévu et la capacité : la capacité doit couvrir l'effectif prévu et rester dans les limites du serveur."; return;
        }
        if (mode.value !== "LEGACY" && letters.checked && !["TREATED", "SUCCESS_ONLY"].includes(letterPolicy.value)) { status.textContent = "Choisissez la condition de remise des lettres Checkmate."; return; }
        const label = mode.value === "LEGACY" ? "QR historiques" : mode.value === "EXPLICIT" ? "QR historiques — test" : `jeu sécurisé ${qr.value}`;
        if (!root.confirm(`Créer une NOUVELLE partie dans ${identity.projectId} ?\n\n${playerCount} joueurs prévus · ${MODES[mode.value]} · ${label}.\nLa nouvelle partie sera PRÊTE, pas démarrée. Aucun mode d'une ancienne partie ne sera modifié.`)) return;
        if (!alive()) return;
        if (typeof root.crypto?.getRandomValues !== "function") { status.textContent = "Création impossible : identifiant de demande sécurisé indisponible."; return; }
        const bytes = root.crypto.getRandomValues(new Uint8Array(16));
        const requestId = "NS1_" + Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
        const data = { playerCount, randomMissionCount,
          newSessionRequest: Object.freeze({ id: requestId, mode: mode.value, projectId: identity.projectId,
            expectedSessionId: options.current.sessionId, confirm: true, experimentalAcknowledged: mode.value !== "LEGACY" && ack.checked }) };
        if (mode.value !== "LEGACY") Object.assign(data, { participationMode: "EXPLICIT_V1", participantCapacity: max, courseExpressMode: "ASSIGNED_PAIR_V1" });
        if (mode.value === "SECURE") Object.assign(data, { locationQrMode: "OPAQUE_V1", locationQrSetId: qr.value });
        if (mode.value !== "LEGACY" && letters.checked) data.checkmateLetters = Object.freeze({ version: 1, completionPolicy: letterPolicy.value });
        if(mode.value!=="LEGACY" && preset.value) {
          if(letters.checked) {status.textContent="Le patch V3 conserve la finale historique à quatre preuves. Désactivez la variante par lettres.";return;}
          const personalMissions=["M01","M03","M13","M04","M07","M14","M05","M06","M08","M09"].filter(id=>!optionalMissions.some(n=>n.id==="newSessionInclude"+id&&!n.checked));
          data.participantCapacity=playerCount;
          data.classicV3=Object.freeze({preset:preset.value,flashMode:cells.checked?"CELLS":"CLASSIC",personalMissions,...(formatMinutes.value?{minutes:Number(formatMinutes.value)}:{}),...(quorum.value?{quorum:Number(quorum.value)}:{})});
        }
        pending = Object.freeze(data);
      }
      const request = pending; busy = true; controls();
      try {
        const response = await call("createSession")(request);
        if (!alive()) return;
        const result = response.data;
        if (!result?.ok || typeof result.sessionId !== "string" || result.creation?.mode !== request.newSessionRequest.mode ||
            result.creation.locationQrSetId !== (request.locationQrSetId || null) || result.playerCount !== request.playerCount ||
            (request.courseExpressMode !== undefined && result.creation.courseExpressMode !== request.courseExpressMode) ||
            (request.checkmateLetters && JSON.stringify(result.creation.checkmateLetters) !== JSON.stringify(request.checkmateLetters))) throw new Error("Unconfirmed creation");
        pending = null; completed = true;
        status.textContent = `Création ${result.alreadyCreated ? "déjà enregistrée et retrouvée" : "confirmée"} : ${result.sessionId} · ${MODES[result.creation.mode]}${result.creation.locationQrSetId ? " · jeu " + result.creation.locationQrSetId : ""}. Aucun top départ envoyé par ce formulaire.`;
        Promise.resolve(onCreated(result)).catch(() => {});
      } catch (error) {
        if (alive()) {
          if (definite(error)) { pending = null; options = null; status.textContent = "Création refusée : session, configuration ou QR modifiés. Aucune partie existante n'a été remplacée. Actualisez et confirmez de nouveau."; }
          else status.textContent = "Résultat incertain. Réessayez la même création : son identifiant est conservé pour éviter une deuxième partie. Ne recommencez pas avec un autre formulaire.";
        }
      } finally { busy = false; controls(); }
    };
    function observeRuntime(runtime) {
      if (!alive() || pending || !options) return;
      const sid = runtime?.sessionId || null, state = sid ? runtime.status : "NONE";
      if (sid !== options.current.sessionId || state !== options.current.status) {
        // Only an observed end of the blocking game schedules another read.
        // No stop/create/start is ever sent automatically.
        const ended = !completed && options.current.canCreate === false &&
          sid === options.current.sessionId && state === "FINISHED";
        generation++; busy = false; options = null; ack.checked = paper.checked = false;
        if (!completed) status.textContent = "L'état de la session a changé. Actualisez les options avant de créer une partie.";
        controls();
        if (ended) scheduleOptionsRead();
      }
    }
    function dispose() { disposed = true; generation++; options = pending = null; all.forEach(n => { n.disabled = true; }); }
    function scheduleOptionsRead() {
      const ticket = generation;
      // Defer until mounting is finished. An immediate manual check wins and
      // invalidates this scheduled read, so initialization cannot duplicate it.
      Promise.resolve().then(() => {
        if (alive() && ticket === generation && !options && !pending && !busy && !completed) return refresh.onclick();
      });
    }
    qrOptions(); controls();
    scheduleOptionsRead();
    return Object.freeze({ observeRuntime, dispose });
  }
  root.SpySessionCreation = Object.freeze({ mount });
})(globalThis);
