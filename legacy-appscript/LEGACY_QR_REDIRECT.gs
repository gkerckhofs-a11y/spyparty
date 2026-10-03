/**
 * SPY PARTY — PONT QR LEGACY -> FIREBASE
 *
 * Objectif : conserver les QR déjà imprimés qui pointent vers l'ancien
 * déploiement Apps Script. Le navigateur est immédiatement envoyé vers
 * l'application Firebase en conservant les paramètres du QR.
 *
 * Exemples :
 *   ancien .../exec?t=TOKEN-SIS-007 -> https://spy-party-b48ad.web.app/?t=TOKEN-SIS-007
 *   ancien .../exec?loc=D01          -> https://spy-party-b48ad.web.app/?loc=D01
 *
 * IMPORTANT : cette fonction doit remplacer l'ancien doGet(e) du projet
 * Apps Script correspondant EXACTEMENT à l'URL déjà imprimée sur les QR.
 * Ensuite : Déployer > Gérer les déploiements > Modifier > Nouvelle version.
 * Ne créez pas un nouveau déploiement, sinon l'ancienne URL imprimée ne changera pas de comportement.
 */

var SPY_FIREBASE_URL = 'https://spy-party-b48ad.web.app/';

function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  var forwarded = {};

  Object.keys(params).forEach(function(key) {
    var value = params[key];
    if (value !== null && value !== undefined && String(value) !== '') {
      forwarded[String(key)] = String(value);
    }
  });

  // Compatibilité supplémentaire avec d'éventuelles anciennes variantes.
  if (!forwarded.t && forwarded.token) forwarded.t = forwarded.token;
  if (!forwarded.loc && forwarded.location) forwarded.loc = forwarded.location;

  var query = Object.keys(forwarded)
    .sort()
    .map(function(key) {
      return encodeURIComponent(key) + '=' + encodeURIComponent(forwarded[key]);
    })
    .join('&');

  var target = SPY_FIREBASE_URL + (query ? '?' + query : '');
  var jsTarget = JSON.stringify(target).replace(/</g, '\\u003c');
  var htmlTarget = escapeHtmlAttribute_(target);

  var html =
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="refresh" content="0;url=' + htmlTarget + '">' +
    '<title>Spy Party</title></head><body>' +
    '<p>Connexion au terminal sécurisé…</p>' +
    '<script>window.location.replace(' + jsTarget + ');<\/script>' +
    '<p><a href="' + htmlTarget + '">Ouvrir Spy Party</a></p>' +
    '</body></html>';

  return HtmlService
    .createHtmlOutput(html)
    .setTitle('Spy Party');
}

function escapeHtmlAttribute_(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
