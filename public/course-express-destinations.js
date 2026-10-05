(function (root) {
  "use strict";
  const MODE = "ASSIGNED_PAIR_V1";
  const esc = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function applies(state, session) { return state?.destinationMode === MODE || session?.courseExpressMode === MODE; }
  function valid(state) {
    const list = state?.destinations;
    return state?.destinationMode === MODE && Array.isArray(list) && list.length === 2 &&
      list.every(row => typeof row?.locationId === "string" && /^D\d{2}$/.test(row.locationId) && typeof row?.name === "string" && row.name.trim()) &&
      list[0].locationId !== list[1].locationId;
  }
  function brief(state, session, fallback = "") {
    return applies(state, session)
      ? "Rejoignez les deux lieux attribués ci-dessous et scannez leur QR avant la fin du compte à rebours. L'ordre est libre ; les autres points ne comptent pas."
      : fallback;
  }
  function render(state) {
    if (!valid(state)) return '<div class="notice compact mission-objective">Vos deux destinations ne sont pas encore disponibles. Revenez au terminal ; contactez l’organisateur si cette situation persiste. Aucun autre QR ne peut les remplacer.</div>';
    const scanned = Array.isArray(state.scannedLocations) ? state.scannedLocations : [];
    return '<div class="notice compact mission-objective"><div class="eyebrow">VOS DEUX DESTINATIONS · ORDRE LIBRE</div>' +
      state.destinations.map(row => '<p><strong>' + esc(row.name) + '</strong> <span class="muted">' + esc(row.locationId) + '</span><br>' +
        (scanned.includes(row.locationId) ? '✓ Lieu validé' : 'À rejoindre et à scanner') + '</p>').join('') + '</div>';
  }
  root.SpyCourseDestinations = Object.freeze({ applies, valid, brief, render });
})(globalThis);
