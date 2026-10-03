/* Lot 08b2. Load before Firebase/app: capture an incoming QR in memory only.
 * This parser does not authorize a scan. The server verifies proof and mission.
 * No localStorage/sessionStorage, DOM token, console output or network request. */
(function (root) {
  "use strict";
  const TOKEN = /^L1_[0-9a-f]{64}$/;
  const ID = /^D\d{2}$/;
  const INVALID = "QR de lieu non reconnu. Scannez le QR complet fourni par l'organisateur.";
  function invalid() { throw new Error(INVALID); }
  function fields(value) {
    // String form is only the internal compatibility path for old decoded QR.
    // It is never constructed by dropping a token from a malformed secure QR.
    if (typeof value === "string") value = { locationId: value };
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        Object.keys(value).some(k => !["locationId", "locationToken"].includes(k)) ||
        typeof value.locationId !== "string" || !ID.test(value.locationId)) invalid();
    const output = { locationId: value.locationId };
    if (Object.hasOwn(value, "locationToken")) {
      if (typeof value.locationToken !== "string" || !TOKEN.test(value.locationToken)) invalid();
      output.locationToken = value.locationToken;
    }
    return Object.freeze(output);
  }
  function sameProject(url, origin) {
    const here = new URL(origin);
    if (url.protocol !== "https:" || here.protocol !== "https:" || url.username || url.password || url.port) return false;
    if (url.origin === here.origin) return true;
    const aliases = /^([a-z0-9-]+)\.(?:web\.app|firebaseapp\.com)$/;
    const a = url.hostname.match(aliases), b = here.hostname.match(aliases);
    return !!a && !!b && a[1] === b[1];
  }
  function parse(rawValue, origin) {
    if (typeof rawValue !== "string" || rawValue.length > 2048) return null;
    const raw = rawValue.trim();
    // Old printed Dxx codes remain usable only in an unprotected session.
    // OPAQUE_V1 on the server rejects these without a proof.
    if (/^D\d{2}$/i.test(raw)) return fields(raw.toUpperCase());
    try {
      if (!raw || /[\u0000-\u0020\u007f\\]/.test(raw)) return null;
      const url = new URL(raw, origin);
      if (!sameProject(url, origin) || !["/", "/index.html"].includes(url.pathname)) return null;
      const query = [...url.searchParams];
      if (query.length !== 1 || query[0][0] !== "loc" || !ID.test(query[0][1])) return null;
      const locationId = query[0][1];
      if (!url.hash) return fields(locationId);
      const fragment = [...new URLSearchParams(url.hash.slice(1))];
      if (fragment.length !== 1 || fragment[0][0] !== "locationToken") return null;
      return fields({ locationId, locationToken: fragment[0][1] });
    } catch (_) { return null; }
  }
  function captureEntry(location, history) {
    const empty = { scan: null, error: null };
    if (!location?.href) return empty;
    try {
      const url = new URL(location.href);
      const fragment = new URLSearchParams(url.hash.slice(1));
      const isLocation = url.searchParams.has("loc") || url.searchParams.has("locationToken") || fragment.has("locationToken");
      if (!isLocation) return empty; // Agent tokens and recovery URLs stay separate.
      const scan = parse(url.href, url.origin);
      // Scrub even an invalid proof, including a token wrongly put in the query.
      // Never proceed if the browser cannot safely remove the incoming secret.
      if (url.hash || url.searchParams.has("locationToken")) {
        url.hash = "";
        url.searchParams.delete("locationToken");
        history.replaceState(history.state, "", url.pathname + url.search);
      }
      return { scan, error: scan ? null : INVALID };
    } catch (_) { return { scan: null, error: "Impossible d'ouvrir ce QR en sécurité. Revenez au terminal puis rescannnez le QR." }; }
  }
  let incoming = captureEntry(root.location, root.history);
  function takeEntry() {
    const result = incoming;
    incoming = { scan: null, error: null };
    return result;
  }
  root.SpyLocationQr = Object.freeze({ parse, fields, takeEntry, captureEntry });
})(globalThis);
