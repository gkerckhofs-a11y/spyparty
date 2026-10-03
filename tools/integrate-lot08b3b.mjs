import fs from 'node:fs';
import crypto from 'node:crypto';
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected exact anchor: '+a.slice(0,80));return s.replace(a,b);}
const read=f=>fs.readFileSync(f,'utf8');
function blobHash(s){const b=Buffer.from(s);return crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex');}
const encoder=read('public/vendor/qrcode-arase.js');
if(blobHash(encoder)!=='df13f829bf41f36b82f0ed85751ed3b4c39cfeb8')throw new Error('Upstream encoder integrity mismatch');
let org=read('public/qr-organizer.js');
if(blobHash(org)!=='6ad0d9199e5aa1fdf1d807f4b0f3529f09614639')throw new Error('Organizer base changed');
org=once(org,'    host.appendChild(card);',`    const printLink = element("a", "IMPRIMER / RÉIMPRIMER LES QR SAUVEGARDÉS", "button");
    printLink.href = "/qr-print.html"; printLink.target = "_blank"; printLink.rel = "noopener noreferrer";
    card.appendChild(printLink);
    host.appendChild(card);`);
let print=read('public/qr-print.js');
print=once(print,'entry.name.length > 70 ? " long" : ""','entry.name.length > 110 ? " very-long" : entry.name.length > 60 ? " long" : entry.name.length > 30 ? " medium" : ""');
print=once(print,'    if (!input || !host) return null;','    if (!input || !host || input.dataset.printMounted === "1") return null;\n    input.dataset.printMounted = "1";');
print=once(print,'go.disabled = busy || !model || !selected.length || !confirm.checked || disposed || !printable;',
 'go.disabled = busy || !model || !selected.length || !confirm.checked || disposed || !printable || !pageStyle.sheet;');
print=once(print,'const ready = !go.disabled && !busy && printable;',
 'const ready = !go.disabled && !busy && printable && !!pageStyle.sheet;');
print=once(print,'      finally { afterPrint(); }',
 '      // afterprint clears the class; do not clear early on non-blocking browsers.');
print=once(print,'catch (_) { status.textContent = "Impression indisponible dans ce navigateur. La sauvegarde privée reste inchangée."; }',
 'catch (_) { afterPrint(); status.textContent = "Impression indisponible dans ce navigateur. La sauvegarde privée reste inchangée."; }');
let css=read('public/qr-print.css');
css=once(css,'.location-name.long { font-size: 12pt; line-height: 1.15; }',
 '.location-name.medium { font-size: 14pt; line-height: 1.1; }\n.location-name.long { font-size: 12pt; line-height: 1.1; }\n.location-name.very-long { font-size: 10pt; line-height: 1.1; }');
const license=`MIT License

Copyright (c) 2009 Kazuhiko Arase

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
const note=[
 'QR Code Generator for JavaScript — Kazuhiko Arase',
 'Upstream: https://github.com/kazuhikoarase/qrcode-generator',
 'Inspected path: js/dist/qrcode.js',
 'Exact Git blob: df13f829bf41f36b82f0ed85751ed3b4c39cfeb8',
 'Source: https://api.github.com/repos/kazuhikoarase/qrcode-generator/git/blobs/df13f829bf41f36b82f0ed85751ed3b4c39cfeb8',
 'Byte-for-byte vendored; MIT license retained in qrcode-arase.LICENSE.txt.',
 'Used only by qr-print.html. No runtime CDN or external QR generation API.',
 'Every generated QR is decoded by the existing jsQR library before printing.'
].join('\n')+'\n';
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Lot 08b3b — impression locale des QR depuis la sauvegarde privée', '',
 'Lien IMPRIMER / RÉIMPRIMER LES QR SAUVEGARDÉS ajouté au panneau organisateur. Ouvre qr-print.html dans un onglet séparé sans clé, jeu ou fichier dans l’URL. La page ne charge ni Firebase ni app.js, ne reçoit aucun privilège du dashboard et n’effectue aucune opération de partie. Elle n’a besoin que du fichier privé local. Pas d’affirmation que le jeu est installé : le projet et le jeu sont affichés pour vérification humaine.', '',
 'La sauvegarde passe par le validateur réel qr-pack-client.readBackup du lot précédent. Les liens EXACTS et leurs clés existantes sont encodés, sans prepare() ni getRandomValues. L’encodeur local qrcode-generator de Kazuhiko Arase (blob vérifié df13f829bf41f36b82f0ed85751ed3b4c39cfeb8, MIT) produit une matrice, avec correction Q et bordure blanche de quatre modules. Le décodeur indépendant jsQR déjà présent relit chaque matrice et compare le contenu au lien sauvegardé avant tout rendu. Erreur sur une fiche : aucun ancien aperçu imprimable n’est conservé.', '',
 'Rendu vectoriel noir/blanc sans décoration dans le symbole, QR de 72 mm bordure comprise, nom exact du lieu, identifiant Dxx et référence du jeu/projet. Disposition A6 105×148 mm : une fiche par page. Disposition A4 : quatre A6 sur 210×296 mm, dix fiches sur trois feuilles ; sélection possible pour réimprimer un seul lieu. Le nom reste intégral (y compris noms longs), rendu comme texte et jamais comme HTML. Les textes d’instruction sont distincts des indices du jeu ; aucun nouveau visuel de mission existant n’est remplacé.', '',
 'Le bouton demande le dialogue natif d’impression / enregistrement PDF après choix des lieux, de la disposition et confirmation. Aucun téléchargement PDF automatisé, pas de succès d’impression inventé après retour du dialogue. Les réglages matériels (format, échelle 100 %, marges nulles, recto, sans en-têtes/pieds de page) doivent être vérifiés. Contenu utile à 7 mm des bords, cadre à 3 mm. La page d’aperçu et le PDF représentent des secrets scannables : ne pas distribuer la planche aux joueurs. Les clés ne figurent pas en texte ni comme liens dans le PDF mais restent naturellement récupérables en scannant les graphismes.', '',
 'La page fixe connect-src none et n’a pas de stockage local/session, log de secret ou service externe de QR. Les scripts/styles locaux sont chargés avant lecture du fichier ; cette isolation ne retire pas une extension de navigateur ni les copies sauvegardées ou imprimées. Clear/pagehide invalide les résultats tardifs et retire les matrices de la page, sans garantie d’effacement sécurisé de la mémoire, des captures ou du spool imprimante. Le back-forward cache d’un navigateur peut nécessiter de recharger cette page fermée avant de réimporter.', '',
 'Vérifications : vrais encodeur/décodeur, validation de backup et rendu SVG dans les tests. Les dix graphismes SVG sont rasterisés puis décodés indépendamment et comparés au lien complet d’origine. Dom/API impression simulés pour confirmations, changements de sélection, fichiers invalides, chargement tardif et fermeture. Les chiffres exacts CI sont consignés dans la PR après lecture, pas déduits du nombre de tests. La recette du dialogue d’impression sur Android/Windows et le scan de véritables feuilles restent nécessaires ; ne pas confondre décodage numérique et test papier.', '',
 'Références primaires consultées le 3 octobre 2026 : code et licence Arase ci-dessus ; MDN Printing https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Media_queries/Printing ; @page size https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40page/size. Aucune police externe, aucun partage de police, aucun paquet réel de production créé ou importé.', '',
 'Aucun changement functions/, règles, config Firebase, anciennes cartes/affiches, données maîtres ou partie active. Aucun déploiement, migration, installation de clés réelles ni fusion dans main. EXPLICIT_V1/OPAQUE_V1 restent à tester globalement. Prochaine passe : choisir explicitement le mode et le jeu de QR pour une NOUVELLE session, sans bascule d’une partie en cours, puis lot 09 prorata selon la feuille de route. Ne pas reprendre 01–08b3b. Les sujets ouverts (droits inter-agences, M11 concurrente, effectifs isolés, paires annulées, indices finaux) restent ouverts.', ''
].join('\n');
const audit=read('docs/AUDIT_2026-10-03.md')+'\n\n## Suivi 08b3b — rendu imprimable des QR\n\nRendu local isolé avec fichier privé validé, mêmes URL/clés, comparaison après décodage et graphismes SVG. Pas de génération de nouvelles clés ou de requête Firebase. Nouveau fichier tiers local Arase sous MIT avec empreinte de blob vérifiée ; pas de mise à jour des dépendances du moteur. Limites : impressions/PDF contenant les QR sensibles, états d’installation non vérifiés hors ligne, paramètres imprimante/scan papier à recetter. Les résultats exacts et le point de reprise sont consignés dans la PR de ce lot après exécution des tests. Les constats globaux de cet audit ne sont pas déclarés corrigés par ce rendu.\n';
for(const [f,c] of Object.entries({'public/qr-organizer.js':org,'public/qr-print.js':print,'public/qr-print.css':css,
 'public/vendor/qrcode-arase.LICENSE.txt':license,'public/vendor/qrcode-arase.SOURCE.txt':note,
 'docs/LOTS_IMPLEMENTATION.md':docs,'docs/AUDIT_2026-10-03.md':audit}))fs.writeFileSync(f,c);
console.log('LOT08B3B_INTEGRATED: local print page, verified vendored encoder, organizer link; no Firebase changes');
