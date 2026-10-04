/* View helpers only. Amounts, secret comparisons, assignments and final rewards
 * remain server-controlled. No protocol answers or complete password in assets. */
(function (root) {
  "use strict";
  const VERSION = "FIELD_V2";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  const enabled = (session, player) => session?.fieldRulesVersion === VERSION || player?.fieldRulesVersion === VERSION;
  function race(state) {
    const places = state?.assignedLocations;
    if (!Array.isArray(places) || places.length !== 2) return '<div class="notice compact">Vos deux postes sont en cours d’attribution. Actualisez le terminal avant de partir.</div>';
    const seen = new Set(state.scannedLocations || []);
    return `<div class="notice compact mission-objective"><strong>VOS DEUX POSTES</strong>${places.map(p => `<p>${seen.has(p.id) ? "✓" : "○"} <strong>${esc(p.name)}</strong> · ${esc(p.id)}</p>`).join("")}<p class="muted compact-text">Trouvez ces deux lieux, dans l’ordre de votre choix. Les autres QR ne comptent pas pour cette course.</p></div>`;
  }
  function finale(player, state) {
    const pieces = player?.finalPieces || [];
    const completed = state?.status === "COMPLETE";
    const ready = state?.status === "ACTIVE";
    return `<section class="card field-final" data-mission-card="M12"><div class="eyebrow">OPÉRATION CHECKMATE</div><h3>Le mot de passe de l’agence</h3>
      <p>À la fin de votre parcours, vous recevez une lettre numérotée. Retrouvez votre agence et assemblez les lettres dans l’ordre de leurs numéros.</p>
      <div class="notice compact">${pieces.length ? `<strong>${pieces.length > 1 ? "VOS LETTRES — dont récupération d’un poste libéré" : "VOTRE LETTRE"}</strong><p class="field-letter">${pieces.map(p => `${esc(p.position)} : <strong>${esc(p.letter)}</strong>`).join(" · ")}</p>` : 'Votre lettre sera disponible quand votre parcours personnel sera terminé.'}</div>
      <p>${Number(state?.finishedCount || 0)}/${Number(state?.participantCount || 0)} parcours terminés · ${Number(state?.letterCount || 0)} lettres à assembler.</p>
      ${completed ? '<div class="notice success"><strong>CHECKMATE ACCOMPLI</strong> — récompense finale enregistrée.</div>' : `<div class="mission-form"><input class="input compact-input" id="field-password" maxlength="256" placeholder="MOT DE PASSE RECONSTITUÉ" autocomplete="off" autocapitalize="characters" ${ready ? "" : "disabled"}><button class="button primary" data-action="field-final" ${ready ? "" : "disabled"}>TRANSMETTRE CHECKMATE</button></div>`}
      <button class="button ghost" data-action="field-refresh">ACTUALISER LES LETTRES</button><p class="muted compact-text">Si quelqu’un quitte le jeu, ses lettres manquantes sont récupérées sans changer le mot de passe. Les lettres partagées avec un retardataire portent le même numéro et ne sont utilisées qu’une fois.</p></section>`;
  }
  function collector(player, session) {
    const targets = ["SIS", "CIA", "KGB", "SDECE"].filter(id => id !== player.agencyId);
    return `<section class="card field-collector"><div class="eyebrow">RENSEIGNEMENTS COLLECTÉS</div><h3>Compromettre un protocole adverse</h3>
      <p>Vous avez découvert les deux phrases de reconnaissance d’une autre agence ? Transmettez-les au Centre.</p>
      <div class="mission-form"><label>Agence visée<select class="input" id="field-target"><option value="">Choisir l’agence…</option>${targets.map(id => `<option value="${id}">${id}</option>`).join("")}</select></label>
      <label>Phrase d’approche<input class="input" id="field-approach" maxlength="240" autocomplete="off"></label>
      <label>Phrase de réponse<input class="input" id="field-response" maxlength="240" autocomplete="off"></label>
      <button class="button primary" data-action="field-collect">TRANSMETTRE LES PHRASES</button></div>
      <p class="muted compact-text">Pénalité maximale : ${Number(session?.collectedIntelPenalty ?? 30)} points. Majuscules, accents et ponctuation sont ignorés ; petites fautes tolérées. Une seule pénalité par agence attaquante et agence cible, jamais de score négatif. N’envoyez pas des essais au hasard.</p><div id="field-feedback" role="status" aria-live="polite"></div></section>`;
  }
  function rules() {
    return `<section class="notice"><h3>Nouvelles opérations</h3><p><strong>Course Express :</strong> deux lieux précis sont affichés sur votre terminal. Scannez uniquement ces deux postes avant la fin du chrono.</p><p><strong>Renseignements collectés :</strong> transmettez les deux phrases de reconnaissance d’une agence adverse pour lui faire perdre des points. Une découverte n’est pas pénalisée à répétition par les membres de votre agence.</p><p><strong>Checkmate :</strong> terminez votre parcours, récupérez votre lettre numérotée, puis recomposez ensemble le mot de passe. Les missions échouées ou abandonnées terminent également leur étape ; leurs points ne sont pas attribués.</p></section>`;
  }
  root.SpyFieldUI = Object.freeze({ VERSION, enabled, race, finale, collector, rules });
})(globalThis);
