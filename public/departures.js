/* Lot 05b2: interface only. All permissions and mutations remain server-side. */
(function (root) {
  "use strict";
  const labels = { NOT_JOINED: "Non inscrit", ACTIVE: "Participant", LEFT: "Démissionnaire", REMOVED: "Retiré" };
  const openStates = ["READY", "RUNNING", "PAUSED"];
  const retryCodes = ["unavailable", "deadline-exceeded", "internal", "unknown", "cancelled", "network-request-failed", ""];
  const errorCode = error => String(error?.code || "").split("/").pop();
  const isPermissionDenied = error => errorCode(error) === "permission-denied";
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(text, id) {
    const node = el("button", text, "button"); node.type = "button"; node.id = id; return node;
  }
  function notice(id) {
    const node = el("p"); node.id = id; node.setAttribute("role", "status"); node.setAttribute("aria-live", "polite"); return node;
  }
  function validateResult(data, request, status) {
    if (!data || data.ok !== true || data.sessionId !== request.sessionId || data.playerId !== request.playerId || data.status !== status) {
      throw new Error("Réponse non confirmée. Réessayez la même demande ou contactez l'organisateur.");
    }
    return data;
  }
  function resumeWarning(data) {
    return Array.isArray(data?.fullCellPending) && data.fullCellPending.length
      ? "Partie reprise. Attention : la synchronisation de Full Cell / Flash Transmission / contacts / renseignements reste à vérifier pour " + data.fullCellPending.join(", ") + "."
      : "";
  }
  function mountOrganizer({ host, call, getSessionId, errorText }) {
    if (!host || document.getElementById("departureOrganizer")) return null;
    const card = el("section", undefined, "card"); card.id = "departureOrganizer";
    const refresh = button("ACTUALISER LES PARTICIPANTS", "departureRefresh");
    const select = el("select", undefined, "input"); select.id = "departureSelect";
    const label = el("label", "Personnage à retirer"); label.htmlFor = select.id;
    const remove = button("RETIRER DE LA PARTIE", "departureRemove"); remove.className = "button danger";
    const counts = notice("departureCounts"); const result = notice("departureResult");
    card.append(el("h2", "Gestion des participants"), el("p", "Version de test. Retirer conserve le dossier et les points. Pour changer de téléphone, utilisez « Récupérer une carte ».", "muted"),
      refresh, counts, label, select, remove, result); host.appendChild(card);
    let rows = [], loadedSession = null, loadedStatus = "", busy = false, disposed = false, generation = 0, pending = null;
    function resetOptions() {
      select.replaceChildren(); const opt = el("option", "Choisir un personnage…"); opt.value = ""; select.appendChild(opt); select.value = "";
    }
    function controls() {
      const row = rows.find(p => p.playerId === select.value);
      refresh.disabled = busy || !!pending || disposed;
      select.disabled = busy || !!pending || disposed;
      remove.disabled = busy || disposed || loadedSession !== getSessionId() || !openStates.includes(loadedStatus) ||
        (!pending && (!row || row.status === "REMOVED"));
      remove.textContent = pending ? "RÉESSAYER LE RETRAIT CONFIRMÉ" : "RETIRER DE LA PARTIE";
    }
    resetOptions(); controls(); select.onchange = controls;
    function contextChanged() {
      if (loadedSession && loadedSession !== getSessionId()) {
        generation++; loadedSession = null; loadedStatus = ""; rows = []; pending = null; busy = false;
        resetOptions(); counts.textContent = ""; result.textContent = "La session a changé. Actualisez la liste.";
      }
      controls();
    }
    refresh.onclick = async () => {
      if (busy || pending || disposed) return;
      const sessionId = getSessionId();
      if (!sessionId) { result.textContent = "Aucune session active."; return; }
      const ticket = ++generation; busy = true; rows = []; loadedSession = sessionId; loadedStatus = ""; resetOptions(); controls();
      try {
        const response = await call("getParticipationRoster")({ sessionId });
        if (disposed || ticket !== generation || sessionId !== getSessionId()) return;
        const data = response.data;
        if (!data || data.sessionId !== sessionId || !Array.isArray(data.players) || !Number.isSafeInteger(data.activeCount)) throw new Error("Liste de participants invalide.");
        rows = data.players.filter(row => typeof row.playerId === "string" && labels[row.status] && Number.isSafeInteger(row.revision));
        loadedStatus = data.status;
        for (const row of rows) {
          const opt = el("option", `${row.agencyId} · ${row.agentCode} — ${labels[row.status]}`);
          opt.value = row.playerId; select.appendChild(opt);
        }
        counts.textContent = `${data.activeCount} participants actifs`;
        result.textContent = openStates.includes(loadedStatus) ? "Sélectionnez le personnage concerné." : "Partie terminée : aucun retrait possible.";
      } catch (error) {
        if (!disposed && ticket === generation && sessionId === getSessionId()) result.textContent = errorText(error);
      } finally { if (ticket === generation) { busy = false; controls(); } }
    };
    remove.onclick = async () => {
      if (busy || disposed) return;
      contextChanged();
      if (remove.disabled) return;
      if (!pending) {
        const row = rows.find(p => p.playerId === select.value);
        if (!row || !root.confirm(`Retirer ${row.agentCode} (${row.agencyId}) de cette partie ?\n\nSa progression et ses points seront conservés. Il ne pourra plus agir. Ce n'est pas une récupération de téléphone.`)) return;
        // Freeze identity and revision only after the organizer confirms.
        pending = Object.freeze({ sessionId: loadedSession, playerId: row.playerId, expectedRevision: row.revision, confirm: true });
      }
      const request = pending; const ticket = generation; busy = true; controls();
      try {
        const response = await call("removeParticipant")(request);
        if (disposed || ticket !== generation || request.sessionId !== getSessionId()) return;
        const data = validateResult(response.data, request, "REMOVED");
        const row = rows.find(p => p.playerId === request.playerId);
        if (row) { row.status = data.status; row.revision = data.revision; }
        pending = null; resetOptions();
        counts.textContent = "Actualisez la liste pour consulter le nouvel effectif.";
        result.textContent = data.reconciliationPending
          ? "Retrait enregistré. Attention : la synchronisation de Full Cell / Flash Transmission / contacts / renseignements reste à vérifier. Ne retirez pas à nouveau ce joueur."
          : "Retrait enregistré. Dossier et points antérieurs conservés.";
      } catch (error) {
        if (!disposed && ticket === generation && request.sessionId === getSessionId()) {
          if (!retryCodes.includes(errorCode(error))) { pending = null; rows = []; resetOptions(); loadedStatus = ""; }
          result.textContent = errorText(error) + (pending ? " Résultat incertain : réessayez la même demande confirmée." : " Actualisez la liste avant une nouvelle confirmation.");
        }
      } finally { if (ticket === generation) { busy = false; controls(); } }
    };
    return Object.freeze({ contextChanged, dispose() { disposed = true; generation++; controls(); } });
  }

  function mountPlayer({ host, call, getContext, onExit, errorText }) {
    if (!host || document.getElementById("departurePlayer")) return null;
    const card = el("details", undefined, "card"); card.id = "departurePlayer";
    const leave = button("DÉMISSIONNER / QUITTER LA PARTIE", "departureLeave"); leave.className = "button danger";
    const result = notice("departurePlayerResult");
    card.append(el("summary", "Quitter la partie"), el("p", "Pour quitter la partie, pas pour changer de téléphone ni abandonner une seule mission. Votre dossier et vos points déjà gagnés restent conservés.", "muted"), leave, result);
    host.appendChild(card);
    let pending = null, busy = false, disposed = false;
    function refresh() {
      const c = getContext();
      const supported = c.session?.participationMode === "EXPLICIT_V1" && c.player?.participation?.status === "ACTIVE" && openStates.includes(c.session?.status);
      card.hidden = !supported && !pending;
      leave.disabled = busy || disposed || (!pending && !supported);
      leave.textContent = pending ? "RÉESSAYER LE DÉPART CONFIRMÉ" : "DÉMISSIONNER / QUITTER LA PARTIE";
    }
    refresh();
    leave.onclick = async () => {
      if (busy || disposed) return;
      refresh(); if (leave.disabled) return;
      if (!pending) {
        const c = getContext();
        if (!root.confirm("Quitter cette partie ?\n\nVos points et votre dossier seront conservés, mais vous ne pourrez plus jouer. Pour changer de téléphone, annulez et contactez l'organisateur.")) return;
        pending = Object.freeze({ sessionId: c.sessionId, playerId: c.playerId, expectedRevision: c.player.participation.revision, confirm: true });
      }
      const request = pending; busy = true; refresh();
      try {
        const response = await call("leaveSession")(request);
        if (disposed) return;
        const data = validateResult(response.data, request, "LEFT");
        pending = null;
        onExit(data.reconciliationPending
          ? "Votre départ est enregistré. Demandez à l'organisateur de vérifier la synchronisation de Full Cell / Flash Transmission / contacts / renseignements."
          : "Votre départ est enregistré. Votre dossier et vos points antérieurs sont conservés. Merci d'avoir participé !", "LEFT");
      } catch (error) {
        if (!disposed) {
          if (!retryCodes.includes(errorCode(error))) pending = null;
          result.textContent = errorText(error) + (pending ? " Résultat incertain : réessayez la même demande." : " Contactez l'organisateur si nécessaire.");
        }
      } finally { busy = false; refresh(); }
    };
    return Object.freeze({ refresh,
      restorePendingTo(host) {
        if (!pending || disposed || !host) return false;
        card.open = true;
        (host.querySelector?.(".wrap") || host).appendChild(card);
        refresh();
        return true;
      },
      dispose() { disposed = true; refresh(); }
    });
  }
  function renderClosed({ host, message, status }) {
    const shell = el("div", undefined, "shell"); const wrap = el("div", undefined, "wrap narrow");
    const card = el("section", undefined, "card");
    const title = status === "LEFT" ? "Participation terminée" : status === "REMOVED" ? "Personnage retiré de la partie" : "Terminal non autorisé";
    const heading = el("h1", title); heading.tabIndex = -1;
    const text = notice("departureClosedMessage"); text.textContent = message;
    card.append(heading, text, el("p", "Pour toute question ou un problème de téléphone, contactez l'organisateur. Cette page ne réinscrit personne automatiquement.", "muted"));
    wrap.appendChild(card); shell.appendChild(wrap); host.replaceChildren(shell); heading.focus();
  }
  root.SpyDepartures = Object.freeze({ mountOrganizer, mountPlayer, renderClosed, resumeWarning, isPermissionDenied });
})(globalThis);
