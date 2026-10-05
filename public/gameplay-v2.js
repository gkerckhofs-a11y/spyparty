/* Player panels for new sessions only. No key/letter saved in local storage.
 * Existing bottom navigation, QR scanner and historical Checkmate stay intact. */
(function (root) {
  "use strict";
  const agencies = ["SIS", "CIA", "KGB", "SDECE"];
  function courseHtml(player, esc) {
    const value = player?.courseAssignment;
    if (!value || !Array.isArray(value.targets) || value.targets.length !== 2) return "";
    const seen = player.missions?.M13?.scannedLocations || [];
    return `<div class="notice compact mission-objective"><div class="eyebrow">VOS DEUX POINTS ASSIGNÉS</div>${value.targets.map(p => `<p><strong>${seen.includes(p.id) ? "✓ " : ""}${esc(p.name)}</strong> · ${esc(p.id)}</p>`).join("")}<p class="muted compact-text">Retrouvez ces deux lieux dans l'ordre de votre choix. Les autres QR ne comptent pas pour cette course.</p></div>`;
  }
  function mount({ intelHost, missionHost, getContext, call }) {
    if (!intelHost || !missionHost) return null;
    const el = (tag, text, className) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (className) n.className = className; return n; };
    const intel = el("section", undefined, "card"), final = el("section", undefined, "card"); intel.hidden = final.hidden = true;
    intel.id = "collectedInformationV2"; final.id = "checkmateLettersV2";
    const agency = el("select", undefined, "input compact-input"), phrase = el("textarea", undefined, "input compact-input");
    agency.setAttribute("aria-label", "Agence concernée"); phrase.setAttribute("aria-label", "Phrase secrète collectée"); phrase.maxLength = 256; phrase.rows = 2;
    phrase.placeholder = "Phrase de reconnaissance ou réponse entendue";
    const transmit = el("button", "TRANSMETTRE L'INFO COLLECTÉE", "button primary"); transmit.type = "button";
    const intelHelp = el("p", "", "muted compact-text"), infoResult = el("p"); infoResult.setAttribute("role", "status");
    intel.append(el("h3", "Info collectée"), el("p", "Vous avez appris une phrase secrète d'une autre agence ? Transmettez-la au Centre."), agency, phrase, transmit, intelHelp, infoResult);
    const letter = el("p", "Votre lettre sera remise à la clôture de votre dossier personnel.", "notice"), progress = el("p");
    const password = el("input", undefined, "input compact-input"); password.placeholder = "MOT DE PASSE RECOMPOSÉ"; password.maxLength = 256; password.autocomplete = "off"; password.setAttribute("aria-label", "Mot de passe final de l'agence");
    const submit = el("button", "TRANSMETTRE CHECKMATE", "button primary"), refresh = el("button", "ACTUALISER LES LETTRES", "button"); submit.type = refresh.type = "button";
    const finalResult = el("p"); finalResult.setAttribute("role", "status");
    final.append(el("h3", "Checkmate — le mot de passe de votre agence"), letter, progress,
      el("p", "Rassemblez les lettres des participants encore actifs, dans l'ordre des positions affichées. Ignorez les positions absentes. Un départ ne modifie pas les lettres déjà remises ; un retardataire reçoit sa propre position.", "muted compact-text"),
      el("p", "La lettre est remise lorsque toutes vos missions personnelles ont été traitées, y compris celles abandonnées ou échouées. Family Reunion reste obligatoire. La chaîne collective doit aussi être terminée avant l'envoi final.", "muted compact-text"),
      password, submit, refresh, finalResult);
    intelHost.appendChild(intel); missionHost.appendChild(final);
    let identity = "", revision = 0, view = null, busyRead = false, busyInfo = false, busyFinal = false, disposed = false, lastFetch = 0;
    const identityOf = c => c?.sessionId && c?.playerId ? c.sessionId + ":" + c.playerId : "";
    const context = () => getContext();
    function current(ticket, key) { return !disposed && revision === ticket && identityOf(context()) === key; }
    function controls() {
      const c = context(), active = c?.session?.status === "RUNNING";
      transmit.disabled = disposed || busyInfo || !active; phrase.disabled = disposed || busyInfo || !active; agency.disabled = phrase.disabled;
      submit.disabled = disposed || busyFinal || !active || !view?.final?.ready; password.disabled = disposed || busyFinal || !active || !!view?.final?.complete;
      refresh.disabled = disposed || busyRead;
    }
    function show() {
      if (!view) { controls(); return; }
      const f = view.final;
      intelHelp.textContent = `Jusqu'à ${view.phrasePenalty} points retirés, sans transfert. Tolérance : ${view.phraseTolerance} % de correspondance. Une même phrase ne retire des points qu'une fois à l'agence concernée. Attendez 20 secondes entre les tentatives.`;
      letter.textContent = f.myLetter ? `VOTRE LETTRE : ${f.myLetter.letter} · POSITION ${f.myLetter.position}` : "Votre lettre sera remise à la clôture de votre dossier personnel.";
      progress.textContent = f.complete ? `CHECKMATE ACCOMPLI · ${f.points} points agence enregistrés.` : `${f.deliveredCount}/${f.activeCount} dossiers clos. Positions actuelles : ${f.positions.join(" · ") || "aucune"}.${f.gateReady ? "" : " Terminez aussi la chaîne collective pour débloquer la transmission finale."}`;
      controls();
    }
    async function update(force = false) {
      if (disposed) return;
      const c = context();
      const enabled = c?.session?.gameplayRules?.version === 2;
      intel.hidden = final.hidden = !enabled;
      if (!enabled || !c.player || !identityOf(c)) return;
      const key = identityOf(c);
      if (key !== identity) {
        revision++; identity = key; view = null; phrase.value = password.value = ""; infoResult.textContent = finalResult.textContent = "";
        agency.replaceChildren();
        agencies.filter(a => a !== c.player.agencyId).forEach(a => { const option = el("option", a); option.value = a; agency.appendChild(option); });
      }
      controls();
      if (busyRead || (!force && Date.now() - lastFetch < 15000)) return;
      const ticket = revision; busyRead = true; lastFetch = Date.now(); controls();
      try {
        const result = (await call("getGameplayV2Status")({ sessionId: c.sessionId, playerId: c.playerId })).data;
        if (!current(ticket, key)) return;
        if (!result?.ok || result.sessionId !== c.sessionId || result.playerId !== c.playerId || result.version !== 2 || !result.final || !Array.isArray(result.final.positions)) throw new Error("Invalid status");
        view = result; show();
      } catch (_) { if (current(ticket, key)) { view = null; finalResult.textContent = "Mise à jour momentanément indisponible. Actualisez sans changer de carte."; } }
      finally { busyRead = false; controls(); }
    }
    transmit.onclick = async () => {
      if (transmit.disabled) return;
      const c = context(), key = identityOf(c), ticket = revision;
      const text = phrase.value.trim(), targetAgencyId = agency.value;
      if (!text) { infoResult.textContent = "Indiquez une phrase complète."; return; }
      busyInfo = true; controls();
      try {
        const r = (await call("submitCollectedInfo")({ sessionId: c.sessionId, playerId: c.playerId, targetAgencyId, phrase: text })).data;
        if (current(ticket, key)) { infoResult.textContent = r?.message || "Transmission non confirmée."; if (r?.status === "SUCCESS" || r?.status === "ALREADY_REPORTED") phrase.value = ""; }
      } catch (e) { if (current(ticket, key)) infoResult.textContent = String(e?.code || "").includes("resource-exhausted") ? "Patientez 20 secondes entre deux transmissions." : "Transmission non confirmée. Réessayez sans changer de carte ; une phrase déjà signalée n'entraînera pas de double retrait."; }
      finally { busyInfo = false; controls(); }
    };
    submit.onclick = async () => {
      if (submit.disabled || !view) return;
      const c = context(), key = identityOf(c), ticket = revision, rosterRevision = view.final.rosterRevision;
      busyFinal = true; controls();
      try {
        const r = (await call("submitCheckmate")({ sessionId: c.sessionId, playerId: c.playerId, password: password.value, rosterRevision })).data;
        if (current(ticket, key)) { finalResult.textContent = r?.message || "Résultat non confirmé."; if (r?.status === "SUCCESS") password.value = ""; await update(true); }
      } catch (_) { if (current(ticket, key)) { finalResult.textContent = "Transmission refusée ou non confirmée. Vérifiez l'effectif, les positions et les étapes collectives, puis actualisez."; await update(true); } }
      finally { busyFinal = false; controls(); }
    };
    refresh.onclick = () => update(true);
    const timer = root.setInterval(() => { if (!document.hidden) update(); }, 15000);
    controls();
    return Object.freeze({ update, dispose() { disposed = true; revision++; root.clearInterval(timer); phrase.value = password.value = ""; letter.textContent = ""; view = null; intel.remove(); final.remove(); } });
  }
  root.SpyGameplayV2 = Object.freeze({ mount, courseHtml });
})(globalThis);
