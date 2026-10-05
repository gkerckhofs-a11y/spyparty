/* Realtime agency subscription starts only after server-verified membership.
 * Identity is checked again before accepting a delayed response. No fallback
 * to an unfiltered query and no local-storage copy of private mission data. */
(function (root) {
  "use strict";
  function connect({ call, getContext, subscribe, onError }) {
    let disposed = false, unsubscribe = null;
    const start = { ...getContext() };
    const matches = c => c?.uid === start.uid && c?.sessionId === start.sessionId &&
      c?.playerId === start.playerId && c?.agencyId === start.agencyId;
    const ready = (async () => {
      try {
        if (!start.uid || !start.sessionId || !start.playerId || !start.agencyId) throw new Error("Missing context");
        const data = (await call("prepareAgencyMissionAccess")({ sessionId: start.sessionId, playerId: start.playerId })).data;
        if (disposed || !matches(getContext())) return;
        if (data?.ok !== true || data.sessionId !== start.sessionId || data.playerId !== start.playerId || data.agencyId !== start.agencyId) throw new Error("Unconfirmed agency access");
        unsubscribe = subscribe(start.agencyId);
      } catch (_) {
        if (!disposed && matches(getContext())) onError("Lecture des missions d'agence indisponible. Actualisez ce terminal pour rétablir l'accès.");
      }
    })();
    return Object.freeze({ ready, dispose() { disposed = true; if (unsubscribe) { unsubscribe(); unsubscribe = null; } } });
  }
  root.SpyAgencyAccess = Object.freeze({ connect });
})(globalThis);
