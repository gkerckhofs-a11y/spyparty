/* Only the current player's letter is returned by the server. No password or
 * letter persistence; no replacement of personal missions or the QR scanner. */
(function (root) {
  "use strict";
  function mount({ missionHost, getContext, call }) {
    if (!missionHost) return null;
    const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };
    const card = el("section", undefined, "card"); card.id = "checkmateLetters"; card.hidden = true;
    const letter = el("p", "Votre lettre sera remise à la clôture de votre parcours personnel.", "notice"); letter.id = "checkmateMyLetter";
    const progress = el("p"), policy = el("p", "", "muted compact-text"); progress.id = "checkmateLetterProgress";
    const password = el("input", undefined, "input compact-input"); password.id = "checkmatePassword";
    password.placeholder = "MOT DE PASSE RECOMPOSÉ"; password.maxLength = 256; password.autocomplete = "off"; password.spellcheck = false;
    password.setAttribute("aria-label", "Mot de passe final de votre agence");
    const send = el("button", "TRANSMETTRE CHECKMATE", "button primary"), refresh = el("button", "ACTUALISER LES POSITIONS", "button");
    send.type = refresh.type = "button"; send.id = "checkmateSend"; refresh.id = "checkmateRefresh";
    const result = el("p"); result.id = "checkmateResult"; result.setAttribute("role", "status"); result.setAttribute("aria-live", "polite");
    card.append(el("h3", "Checkmate — le mot de passe de votre agence"), letter, progress, policy,
      el("p", "Retrouvez vos collègues et assemblez leurs lettres dans l'ordre des positions affichées. Ignorez les positions absentes. Les départs ne changent pas les lettres restantes ; un retardataire ajoute sa position. Ce mot de passe n'est pas forcément un mot du dictionnaire.", "muted compact-text"),
      password, send, refresh, result);
    missionHost.appendChild(card);
    const keyOf = c => `${c?.uid || ""}/${c?.sessionId || ""}/${c?.playerId || ""}`;
    let identity = null, disposed = false, generation = 0, reading = false, sending = false, view = null, lastRead = 0;
    function current(ticket, key) { return !disposed && generation === ticket && keyOf(getContext()) === key; }
    function enabled(c) { return c?.session?.checkmateLetters?.version === 1 && c?.player?.participation?.status === "ACTIVE"; }
    function controls() {
      const c = getContext(), available = enabled(c) && c.session.status === "RUNNING" && !!c.uid;
      send.disabled = disposed || sending || !available || !view?.final?.ready;
      password.disabled = disposed || sending || !available || !!view?.final?.complete;
      refresh.disabled = disposed || reading || !enabled(c) || !c.uid;
    }
    function valid(data, c) {
      const f = data?.final;
      return data?.ok === true && data.version === 1 && data.sessionId === c.sessionId && data.playerId === c.playerId &&
        ["TREATED", "SUCCESS_ONLY"].includes(data.completionPolicy) && f && typeof f.complete === "boolean" && typeof f.ready === "boolean" &&
        typeof f.gateReady === "boolean" && Array.isArray(f.positions) && f.positions.length <= 120 && new Set(f.positions).size === f.positions.length &&
        f.positions.every((v, i) => Number.isSafeInteger(v) && v > 0 && v <= 120 && (!i || v > f.positions[i - 1])) &&
        f.activeCount === f.positions.length && Number.isSafeInteger(f.deliveredCount) && f.deliveredCount >= 0 && f.deliveredCount <= f.activeCount &&
        Number.isSafeInteger(f.rosterRevision) && f.rosterRevision >= 0 && typeof f.points === "number" && Number.isFinite(f.points) && f.points >= 0 &&
        (f.myLetter === null || (f.myLetter && /^[A-Z]$/.test(f.myLetter.letter) && f.positions.includes(f.myLetter.position)));
    }
    function show() {
      if (!view) { letter.textContent = "Lecture de votre lettre en attente."; progress.textContent = ""; controls(); return; }
      const f = view.final;
      letter.textContent = f.myLetter ? `VOTRE LETTRE : ${f.myLetter.letter} · POSITION ${f.myLetter.position}` : "Votre lettre sera remise à la clôture de votre parcours personnel.";
      progress.textContent = f.complete ? `CHECKMATE ACCOMPLI · ${f.points} points agence enregistrés.` : `${f.deliveredCount}/${f.activeCount} parcours clos. Positions actuelles : ${f.positions.join(" · ") || "aucune"}.${f.gateReady ? "" : " Terminez aussi la chaîne collective avant la transmission finale."}`;
      policy.textContent = view.completionPolicy === "TREATED"
        ? "Règle de cette partie : missions réussies, échouées ou abandonnées comptent comme traitées. Family Reunion doit être réussie."
        : "Règle de cette partie : chaque mission personnelle doit être réussie pour recevoir sa lettre. Un échec ou un abandon peut bloquer le final.";
      controls();
    }
    async function update(force = false) {
      if (disposed) return;
      const c = getContext();
      if (identity !== null && identity !== keyOf(c)) { dispose(); return; }
      card.hidden = !enabled(c);
      if (!enabled(c) || !c.uid || !c.sessionId || !c.playerId) { generation++; view = null; password.value = ""; show(); return; }
      if (identity === null) identity = keyOf(c);
      controls();
      if (reading || (!force && Date.now() - lastRead < 15000)) return;
      const ticket = generation, key = identity; reading = true; lastRead = Date.now(); controls();
      try {
        const response = (await call("getCheckmateLettersStatus")({ sessionId: c.sessionId, playerId: c.playerId })).data;
        if (!current(ticket, key)) return;
        if (!valid(response, c)) throw new Error("Unconfirmed status");
        view = response; show();
      } catch (_) { if (current(ticket, key)) { view = null; show(); result.textContent = "Lecture du final indisponible. Actualisez les positions sans changer de carte."; } }
      finally { reading = false; controls(); }
    }
    send.onclick = async () => {
      if (disposed || send.disabled || !view) return;
      const c = getContext(), key = keyOf(c), ticket = generation;
      if (identity !== key || !enabled(c) || c.session.status !== "RUNNING") { await update(true); return; }
      if (!/^[A-Z\s-]+$/i.test(password.value.trim()) || password.value.length > 256) { result.textContent = "Saisissez les lettres du mot de passe."; return; }
      sending = true; controls();
      try {
        const data = (await call("submitCheckmate")({ sessionId: c.sessionId, playerId: c.playerId,
          password: password.value, rosterRevision: view.final.rosterRevision })).data;
        if (!current(ticket, key)) return;
        if (data?.ok !== true || !["SUCCESS", "FAIL"].includes(data.status) || typeof data.message !== "string") throw new Error("Unconfirmed submission");
        result.textContent = data.message;
        if (data.status === "SUCCESS") { password.value = ""; view = { ...view, final: { ...view.final, ready: false, complete: true } }; }
        await update(true);
      } catch (_) { if (current(ticket, key)) { result.textContent = "Transmission refusée ou non confirmée. Actualisez l'effectif et les positions. Un bonus déjà enregistré ne sera pas versé deux fois."; await update(true); } }
      finally { sending = false; controls(); }
    };
    refresh.onclick = () => update(true);
    const timer = root.setInterval(() => { if (!document.hidden) update(); }, 15000);
    function dispose() { disposed = true; generation++; view = null; root.clearInterval(timer); password.value = ""; letter.textContent = ""; result.textContent = ""; controls(); card.remove(); }
    controls();
    return Object.freeze({ update, dispose });
  }
  root.SpyCheckmateLetters = Object.freeze({ mount });
})(globalThis);
