/* Organizer-only diagnostics; no score writes, correction button or polling. */
(function (root) {
  "use strict";
  function mount({ host, call, getIdentity, getSessionId }) {
    if (!host || document.getElementById("scoreAudit")) return null;
    const identity = { ...getIdentity() };
    const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n; };
    const card = el("details"); card.id = "scoreAudit"; card.className = "card";
    card.append(el("summary", "Contrôle des totaux d'agence"),
      el("p", "Vérifie : total = contributions personnelles + bonus, transferts et pénalités nets. Les points individuels ne sont pas additionnés directement : les contributions peuvent être pondérées. Aucun score n'est corrigé ici."));
    const button = el("button", "VÉRIFIER LES TOTAUX"); button.id = "scoreAuditCheck"; button.type = "button"; button.className = "button";
    const status = el("p", "Contrôle à la demande, sans modification de la partie."); status.id = "scoreAuditStatus";
    status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite");
    const content = el("div"); content.id = "scoreAuditContent"; content.style.overflowX = "auto";
    card.append(button, status, content, el("p", "Un solde de bonus négatif peut être normal après un vol ou une pénalité. Ce contrôle arithmétique ne certifie pas que toutes les récompenses ont été gagnées légitimement."));
    host.appendChild(card);
    let disposed = false, pending = false, revision = 0, shownSession = null;
    function alive() {
      if (disposed) return false;
      const current = getIdentity();
      if (!identity.uid || current.uid !== identity.uid || current.projectId !== identity.projectId) { dispose(); return false; }
      return true;
    }
    function clear() { content.replaceChildren(); shownSession = null; }
    function contextChanged() {
      if (!alive()) return;
      if (shownSession && shownSession !== getSessionId()) { revision++; pending = false; clear(); status.textContent = "La partie a changé. Relancez le contrôle des totaux."; }
      button.disabled = pending || !getSessionId();
    }
    const number = v => typeof v === "number" && Number.isFinite(v) ? v.toLocaleString("fr-BE", { maximumFractionDigits: 2 }) : "Indisponible";
    button.onclick = async () => {
      if (!alive() || pending || !getSessionId()) return;
      const sessionId = getSessionId(), ticket = ++revision; shownSession = sessionId; pending = true; button.disabled = true; content.replaceChildren();
      status.textContent = "Lecture des quatre scores…";
      try {
        const response = await call("getAgencyScoreBreakdown")({ sessionId });
        if (!alive() || ticket !== revision || getSessionId() !== sessionId) return;
        const data = response.data;
        if (data?.ok !== true || data.readOnly !== true || data.sessionId !== sessionId || !Array.isArray(data.rows) ||
            data.rows.length !== 4 || typeof data.allConsistent !== "boolean" ||
            data.rows.some((row, i) => row.agencyId !== ["SIS", "CIA", "KGB", "SDECE"][i] || typeof row.consistent !== "boolean")) throw new Error("Invalid report");
        const table = el("table"), head = el("tr");
        for (const text of ["Agence", "Total", "Contributions personnelles", "Bonus / transferts / pénalités nets", "Écart", "Contrôle"]) head.appendChild(el("th", text));
        const thead = el("thead"); thead.appendChild(head); table.appendChild(thead); const body = el("tbody");
        for (const row of data.rows) {
          const tr = el("tr");
          for (const text of [row.agencyId, number(row.score), number(row.personalPoints), number(row.agencyBonus), number(row.difference), row.consistent ? "Cohérent" : "À vérifier"]) tr.appendChild(el("td", text));
          body.appendChild(tr);
        }
        table.appendChild(body); content.appendChild(table);
        status.textContent = `${sessionId} : ${data.allConsistent ? "les quatre totaux sont cohérents" : "au moins un total est manquant ou incohérent"}. Instantané de lecture ; aucune correction effectuée.`;
      } catch (_) { if (alive() && ticket === revision) { clear(); status.textContent = "Contrôle indisponible ou non autorisé. Aucun score modifié."; } }
      finally { if (ticket === revision) { pending = false; contextChanged(); } }
    };
    function dispose() { disposed = true; revision++; pending = false; clear(); button.disabled = true; status.textContent = "Contrôle fermé."; }
    contextChanged(); return Object.freeze({ contextChanged, dispose });
  }
  root.SpyScoreAudit = Object.freeze({ mount });
})(globalThis);
