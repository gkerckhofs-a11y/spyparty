/* A QR opened with the phone camera identifies a place, never a mission. */
(function (root) {
  "use strict";
  function showChoices({ host, locationId, choices, onSelect, returnUrl, errorText }) {
    const shell = document.createElement("div"); shell.className = "shell";
    const wrap = document.createElement("div"); wrap.className = "wrap narrow";
    const card = document.createElement("section"); card.className = "card";
    const title = document.createElement("h1"); title.textContent = "Pour quelle mission ?";
    const description = document.createElement("p");
    description.textContent = `Point ${locationId} reconnu. Rien n'est encore validé. Choisissez l'opération à laquelle appliquer ce QR.`;
    const status = document.createElement("p"); status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite");
    const back = document.createElement("a"); back.className = "button link-button full"; back.href = returnUrl; back.textContent = "RETOURNER AUX MISSIONS";
    card.append(title, description);
    let busy = false;
    const buttons = [];
    for (const choice of choices) {
      const button = document.createElement("button"); button.type = "button"; button.className = "button full";
      button.textContent = `${choice.name} — ${choice.scope === "AGENCY" ? "Agence" : "Personnel"}`;
      button.dataset.mission = choice.missionId;
      button.onclick = async () => {
        if (busy) return;
        busy = true; buttons.forEach(b => { b.disabled = true; });
        status.textContent = "Validation de la mission choisie…";
        try { await onSelect(choice.missionId); }
        catch (error) { status.textContent = errorText(error); busy = false; buttons.forEach(b => { b.disabled = false; }); }
      };
      buttons.push(button); card.appendChild(button);
    }
    if (!choices.length) status.textContent = "Aucune mission de terrain disponible pour le moment. Revenez à votre terminal.";
    card.append(status, back); wrap.appendChild(card); shell.appendChild(wrap); host.replaceChildren(shell);
    return { buttons, status };
  }
  root.SpyScanRouting = Object.freeze({ showChoices });
})(globalThis);
