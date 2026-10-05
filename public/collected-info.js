/* No secret references in this module. Server owns matching, rate limits,
 * deduplication and penalties. No local/session storage or automatic submission. */
(function (root) {
  "use strict";
  const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];
  const same = (a, b) => !!a?.uid && a.uid === b?.uid && a.sessionId === b?.sessionId && a.playerId === b?.playerId;
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };
  function field(host, id, label, tag = "input") {
    const l = el("label", label, "eyebrow"), n = el(tag, undefined, "input compact-input");
    l.htmlFor = id; n.id = id; n.autocomplete = "off"; host.append(l, n); return n;
  }
  function button(host, id, text) { const b = el("button", text, "button primary"); b.id = id; b.type = "button"; host.appendChild(b); return b; }
  function statusNode(host, id) { const n = el("p"); n.id = id; n.setAttribute("role", "status"); n.setAttribute("aria-live", "polite"); host.appendChild(n); return n; }
  function message(error) {
    const code = String(error?.code || "").split("/").pop();
    return ({ "resource-exhausted": "Patientez avant de transmettre une nouvelle phrase.",
      "permission-denied": "Ce terminal n'est plus autorisé. Revenez à votre fiche.",
      unauthenticated: "Identifiez-vous avant de transmettre.",
      "invalid-argument": "Vérifiez les champs saisis.",
      "failed-precondition": "Option indisponible ou partie modifiée. Actualisez ; une vérification organisateur peut être nécessaire.",
      "already-exists": "Cette demande a déjà été utilisée autrement. Actualisez avant de continuer." })[code] || "Réponse incertaine. Aucun nouveau résultat n'est confirmé.";
  }
  function mountPlayer({ host, call, getContext }) {
    if (!host || document.getElementById("collectedInfoPlayer")) return null;
    const identity = { ...getContext() }, card = el("section", undefined, "card collected-info-card"); card.id = "collectedInfoPlayer";
    const heading = el("h2", "Informations collectées"); heading.id = "collectedInfoTitle"; heading.tabIndex = -1;
    card.setAttribute("aria-labelledby", heading.id);
    card.append(heading, el("p", "Vous avez identifié la phrase de reconnaissance d'un agent ennemi ? Choisissez son agence et encodez la phrase ci-dessous. Une validation retire des points à l'agence ciblée, sans en ajouter à la vôtre.", "muted"));
    const availability = statusNode(card, "collectedInfoAvailability");
    availability.className = "notice compact";
    const agency = field(card, "collectedInfoAgency", "Agence ciblée", "select");
    const empty = el("option", "Choisir l'agence…"); empty.value = ""; agency.appendChild(empty);
    for (const id of AGENCIES.filter(a => a !== identity.agencyId)) { const option = el("option", id); option.value = id; agency.appendChild(option); }
    agency.value = "";
    const phrase = field(card, "collectedInfoPhrase", "Phrase de reconnaissance adverse", "textarea"); phrase.maxLength = 256; phrase.rows = 3; phrase.spellcheck = false;
    phrase.placeholder = "Recopiez la phrase complète entendue…";
    phrase.setAttribute("aria-describedby", "collectedInfoAvailability collectedInfoRules");
    const send = button(card, "collectedInfoSend", "TRANSMETTRE LA PHRASE");
    const rules = el("p", undefined, "muted compact-text"); rules.id = "collectedInfoRules"; card.appendChild(rules);
    const status = statusNode(card, "collectedInfoStatus"); host.appendChild(card);
    let disposed = false, busy = false, pending = null;
    function live() { if (disposed) return false; if (!same(identity, getContext())) { dispose(); return false; } return true; }
    function refresh() {
      if (!live()) return;
      const context = getContext(), cfg = context.config;
      // Keep the fields discoverable even when the session has not enabled them.
      // Visibility never enables matching, penalties or a server-side game mode.
      card.hidden = false;
      const available = cfg?.enabled === true && context.status === "RUNNING" && context.participation === "ACTIVE";
      availability.hidden = available;
      if (!context.status) availability.textContent = "Chargement des réglages de la partie…";
      else if (context.status === "FINISHED") availability.textContent = "Partie terminée : les transmissions sont fermées.";
      else if (cfg?.enabled !== true) availability.textContent = "La transmission des phrases adverses n'est pas activée pour cette partie. L'organisateur doit l'activer dans « Info collectée — réglages avant partie », avant le top départ.";
      else if (context.status === "READY") availability.textContent = "La transmission sera disponible au top départ.";
      else if (context.status === "PAUSED") availability.textContent = "Partie en pause : votre saisie est conservée sur cet écran, la transmission reprendra avec le jeu.";
      else if (context.participation !== "ACTIVE") availability.textContent = "La transmission nécessite une participation active. Contactez l'organisateur.";
      else if (!available) availability.textContent = "La partie ne permet pas de transmettre actuellement.";
      else availability.textContent = "";
      rules.textContent = "";
      send.disabled = busy || !available;
      phrase.disabled = agency.disabled = busy || !!pending || !available;
      send.textContent = pending ? "RÉESSAYER LA MÊME TRANSMISSION" : "TRANSMETTRE LA PHRASE";
      if (cfg?.enabled) rules.textContent = `Pénalité maximale : ${cfg.penaltyPoints} points. Une seule validation par phrase et par agence qui la découvre. Délai entre essais : ${cfg.cooldownSeconds} s. La casse, les accents et la ponctuation ne bloquent pas.`;
    }
    send.onclick = async () => {
      refresh(); // Recheck current session state before acting on a click.
      if (!live() || send.disabled) return;
      if (!pending) {
        if (!AGENCIES.includes(agency.value) || agency.value === identity.agencyId || !phrase.value.trim() || phrase.value.length > 256) {
          status.textContent = "Choisissez une agence adverse et recopiez sa phrase complète."; return;
        }
        if (!root.crypto?.getRandomValues) { status.textContent = "Impossible de préparer cette transmission dans ce navigateur."; return; }
        const id = "CI1_" + Array.from(root.crypto.getRandomValues(new Uint8Array(16)), v => v.toString(16).padStart(2, "0")).join("");
        pending = Object.freeze({ sessionId: identity.sessionId, playerId: identity.playerId, targetAgencyId: agency.value, phrase: phrase.value, requestId: id });
      }
      busy = true; refresh();
      try {
        const response = await call("submitCollectedInfo")(pending);
        if (!live()) return;
        const data = response.data;
        if (data?.ok !== true || !["ACCEPTED", "ALREADY_KNOWN", "NOT_RECOGNIZED"].includes(data.status) || data.targetAgencyId !== pending.targetAgencyId ||
            typeof data.deductedPoints !== "number" || !Number.isFinite(data.deductedPoints) || data.deductedPoints < 0) throw new Error("unconfirmed");
        status.textContent = data.message; pending = null;
        if (["ACCEPTED", "ALREADY_KNOWN"].includes(data.status)) phrase.value = "";
      } catch (error) {
        if (live()) {
          const code = String(error?.code || "").split("/").pop();
          if (["resource-exhausted", "permission-denied", "unauthenticated", "invalid-argument", "failed-precondition", "already-exists"].includes(code)) pending = null;
          status.textContent = message(error) + (pending ? " Réessayez la même demande, sans changer la phrase." : "");
        }
      } finally { busy = false; refresh(); }
    };
    function dispose() { disposed = true; pending = null; phrase.value = ""; phrase.disabled = agency.disabled = send.disabled = true; card.remove(); }
    refresh(); return Object.freeze({ refresh, dispose });
  }
  function mountOrganizer({ host, call, getContext }) {
    if (!host || document.getElementById("collectedInfoOrganizer")) return null;
    const card = el("details", undefined, "card"); card.id = "collectedInfoOrganizer";
    card.append(el("summary", "Info collectée — réglages avant partie"), el("p", "Nouvelle option de test. Choisissez vous-même la pénalité et la tolérance avant le top départ ; aucun montant n'est activé automatiquement.", "muted"));
    const load = button(card, "collectedInfoLoad", "LIRE LE RÉGLAGE DE LA PARTIE");
    const enabled = field(card, "collectedInfoEnabled", "Activer pour cette session préparée"); enabled.type = "checkbox";
    const points = field(card, "collectedInfoPoints", "Points retirés par phrase (1 à 10 000)"); points.type = "number"; points.min = "1"; points.max = "10000";
    const tolerance = field(card, "collectedInfoTolerance", "Tolérance aux fautes en % des caractères (0 à 15)"); tolerance.type = "number"; tolerance.min = "0"; tolerance.max = "15";
    const cooldown = field(card, "collectedInfoCooldown", "Délai entre essais d'un joueur, en secondes (5 à 300)"); cooldown.type = "number"; cooldown.min = "5"; cooldown.max = "300";
    card.append(el("p", "La phrase d'approche et la réponse de reconnaissance comptent séparément ; pas le geste. Une pénalité par phrase et par agence adverse qui la découvre, même si plusieurs collègues la transmettent. Retrait plafonné au solde disponible, sans transfert ni prorata. Un solde nul consomme aussi cette découverte.", "muted"),
      el("p", "Accents, casse, espaces et ponctuation ignorés. La tolérance autorise au plus 3 insertions/suppressions/substitutions ; phrases de moins de 20 caractères : comparaison exacte après normalisation. Les chiffres doivent correspondre. Un essai toutes les 2 s maximum pour une agence entière complète le délai individuel.", "muted"));
    const save = button(card, "collectedInfoSave", "ENREGISTRER POUR CETTE PARTIE PRÊTE");
    const status = statusNode(card, "collectedInfoAdminStatus"); host.appendChild(card);
    let loaded = null, busy = false, disposed = false, generation = 0;
    const contextKey = c => `${c?.uid || ""}/${c?.sessionId || ""}`;
    function controls() {
      load.disabled = disposed || busy || !getContext()?.uid || !getContext()?.sessionId;
      const writable = loaded && loaded.status === "READY" && loaded.key === contextKey(getContext());
      for (const n of [enabled, points, tolerance, cooldown, save]) n.disabled = disposed || busy || !writable;
    }
    function contextChanged() {
      if (loaded?.key !== contextKey(getContext())) { generation++; loaded = null; status.textContent = "Relisez la configuration de la session sélectionnée."; }
      controls();
    }
    load.onclick = async () => {
      if (load.disabled) return;
      const current = { ...getContext() }, ticket = ++generation; busy = true; loaded = null; controls();
      try {
        const response = await call("getCollectedInfoConfig")({ sessionId: current.sessionId });
        if (disposed || ticket !== generation || contextKey(current) !== contextKey(getContext())) return;
        const r = response.data;
        if (!r?.ok || r.sessionId !== current.sessionId || !r.config) throw new Error();
        loaded = { key: contextKey(current), ...r }; enabled.checked = r.config.enabled === true;
        points.value = r.config.penaltyPoints ?? ""; tolerance.value = r.config.tolerancePercent ?? ""; cooldown.value = r.config.cooldownSeconds ?? "";
        status.textContent = r.status === "READY" ? "Réglages modifiables avant le départ. Aucune phrase secrète n'est affichée ici." : "Partie déjà commencée : réglages en lecture seule.";
      } catch (error) { if (!disposed && ticket === generation) status.textContent = message(error); }
      finally { busy = false; controls(); }
    };
    save.onclick = async () => {
      if (save.disabled || !loaded) return;
      const ctx = { ...getContext() };
      const request = { sessionId: ctx.sessionId, expectedRevision: loaded.config.revision, enabled: enabled.checked };
      if (enabled.checked) {
        const p = Number(points.value), t = Number(tolerance.value), c = Number(cooldown.value);
        if ([points, tolerance, cooldown].some(n => n.value === "") || !Number.isSafeInteger(p) || p < 1 || p > 10000 || !Number.isSafeInteger(t) || t < 0 || t > 15 || !Number.isSafeInteger(c) || c < 5 || c > 300) {
          status.textContent = "Renseignez explicitement un montant, une tolérance et le délai entre essais."; return;
        }
        Object.assign(request, { penaltyPoints: p, tolerancePercent: t, cooldownSeconds: c });
      }
      if (!root.confirm(`${request.enabled ? "Activer" : "Désactiver"} Info collectée pour ${ctx.sessionId} avant son départ ?\n${request.enabled ? `Pénalité : ${request.penaltyPoints} ; tolérance : ${request.tolerancePercent} % ; délai : ${request.cooldownSeconds} s.` : ""}\nLes réglages seront figés dès que la partie démarre.`)) return;
      const ticket = ++generation; busy = true; controls();
      try {
        const response = await call("configureCollectedInfo")(request);
        if (disposed || ticket !== generation || contextKey(ctx) !== contextKey(getContext())) return;
        if (response.data?.ok !== true) throw new Error();
        loaded = { key: contextKey(ctx), ...response.data }; status.textContent = "Configuration enregistrée pour cette partie prête. Aucun score modifié.";
      } catch (error) { if (!disposed && ticket === generation) { loaded = null; status.textContent = message(error) + " Relisez le réglage avant une nouvelle action."; } }
      finally { busy = false; controls(); }
    };
    function dispose() { disposed = true; generation++; loaded = null; controls(); card.remove(); }
    controls(); return Object.freeze({ contextChanged, dispose });
  }
  root.SpyCollectedInfo = Object.freeze({ mountPlayer, mountOrganizer });
})(globalThis);
