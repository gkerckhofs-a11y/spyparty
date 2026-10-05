# Spy Party — reprise en petits lots

> Décision utilisateur prioritaire du 4 octobre 2026 : **Eyes Only / M04 reste sans prorata**, montant configuré brut pour le joueur et pour l’agence. Le lot 09c proposé n’a pas été intégré et ne doit pas être relancé. M03 et M06 gardent leur prorata ; la suite reprend sur M05 (09d).

Demande de Guilz : segmenter le développement après deux tentatives interrompues.
Référence fonctionnelle : ticket #2 ; prorata et renouvellement des QR de lieux approuvés dans la conversation.

## Point de reprise vérifié le 3 octobre 2026

Les branches `feature/participants-scoring-secure-qr` et `feature/session-v2-roster-scoring-secure-qr` pointaient encore vers `25e587003042e0fb56201d6948b9a2496e8cb39b`, comme la branche de nettoyage. Aucun nouveau commit de fonctionnalité n'y était enregistré. Ne pas supposer que des modifications non enregistrées sont récupérables.

Le nettoyage est dans la PR #1, non fusionnée au moment de la vérification. Les petits lots partent de sa branche, sans fusion ni déploiement automatique. Conserver les deux branches interrompues, sans les écraser.

## Règle de livraison

Une réponse traite un seul sous-lot, avec code enregistré dans Git, tests réellement exécutés et bilan de ce qui reste non intégré. Ne pas enchaîner automatiquement toute cette feuille de route. En cas de blocage, enregistrer un point de reprise avant de terminer la réponse. Aucun délai de réalisation n'est garanti.

| Lot | Périmètre limité | Critère principal |
| --- | --- | --- |
| 01 | Calcul pur du prorata | Module et tests, sans changement des gains réels. |
| 02 | État de participation explicite | Un verrouillage d'écran ou un changement de terminal ne modifie pas l'effectif du modèle. |
| 03 | Inscription selon les cartes et retardataires | Brancher le modèle sur les inscriptions serveur ; 35 prévus / 32 inscrits = 32 participants ; pas de progression d'autrui héritée. |
| 04 | Récupération de terminal par l'organisateur | Reprise contrôlée, ancien terminal révoqué, progression et effectif inchangés. |
| 05 | Retrait / démission et Full Cell | Historique conservé, pas de bonus répété ni de mission terminée rouverte. |
| 06a | Départ pendant M11 | Réattribuer le code nécessaire sans réinitialiser codes, validations ou chrono. |
| 06b | Dépendances des autres missions | Contacts et renseignements non bloquants ; traiter séparément chaque mécanique. |
| 07 | Routage explicite du scan | La mission choisie reste prioritaire même si une autre utilise le même lieu. |
| 08a | Vérification serveur des QR de lieux | Jeton opaque et autorisations ; Dxx seul ne valide rien. |
| 08b | Interface et nouveaux QR | Retirer la saisie manuelle des lieux ; ne pas retirer les réponses ni matricules. |
| 09 | Intégration du score et journal | Effectif capturé transactionnellement, attribution unique, transferts distincts, aucun recalcul historique. |
| 10 | Recette d'intégration et permissions | Émulateur, concurrence et parcours navigateur ; appareils réels explicitement séparés. |

Les droits de lecture/écriture doivent être traités avec chaque API concernée ; la recette finale ne remplace pas ces contrôles. Une étape reste divisible si son périmètre est trop important. Les politiques d'effectif minimal et de redistribution gardent les limites du ticket #2.

## Lot 01 — réalisé, non intégré

- `functions/lib/scoring.js` : calcul personnel `points × 10 / participants`, score personnel brut conservé, bonus collectif non pondéré.
- Capture immuable de la valeur brute, contribution, version de règle et effectif utilisé, sérialisable en JSON.
- Refus des valeurs invalides, d'un effectif nul et des dépassements numériques ; aucun arrondi d'affichage dans le calcul.
- `tests/scoring.test.mjs` : 16 tests exécutés localement sous Node 22.16.0, 16 réussites, aucun échec ou TODO. Ils importent le vrai module.
- Workflow dédié en lecture seule pour exécuter les nouveaux tests et la suite existante, sans identifiants Firebase ni déploiement.
- PR #3 / branche `feature/lot-01-score-core`, commit `85818e05698d21debe4ddb35380f936d0110e646`.

### Limites exactes

**Ce module n'est pas encore appelé par le moteur : aucun score affiché ou stocké n'est modifié.** Il n'implémente ni le registre des participants, ni l'éligibilité aux récompenses, ni les transactions, ni la déduplication des gains. Le lot 09 doit intégrer ces garanties ; les tests de snapshots ne prouvent pas leur présence en production.

Le calcul conserve la précision des nombres JavaScript, pas une arithmétique rationnelle exacte. Les tests de fractions utilisent une tolérance. Arrondir seulement à l'affichage lors de l'intégration.

Une agence vide ne doit pas gagner de bonus collectif : cette vérification appartient à l'éligibilité côté moteur, pas au calcul pur d'une valeur. Infiltration/vols sont des transferts distincts, pas des récompenses négatives à passer dans ces fonctions.

Reproduction : `node --check functions/lib/scoring.js` puis `node --test tests/scoring.test.mjs`.

## Lot 02 — modèle codé et testé, non intégré

Branche `feature/lot-02-participation-core`, basée sur le commit du lot 01 ci-dessus. Le fichier actif `functions/index.js`, le front, les règles, les données et la configuration Firebase ne sont pas modifiés.

### Contrat livré

`functions/lib/participation.js` définit un enregistrement `player.participation` distinct de `player.uid` :

- `schemaVersion: 1` ; `status: NOT_JOINED | ACTIVE | LEFT | REMOVED`.
- `firstJoinedAtMs` : première inscription, conservée après une réintégration explicite.
- `changedAtMs`, `endedAtMs` : horodatages numériques explicites ; `revision` : version de l'état.
- Les champs de réseau, de visibilité et d'association au navigateur n'interviennent jamais dans la sélection ou le comptage des participants.

`createParticipation(atMs)` prépare une carte non inscrite. `transitionParticipation(state, command, atMs)` applique uniquement `JOIN`, `LEAVE`, `REMOVE` ou `REINSTATE` et retourne un nouvel état gelé, sans modifier l'entrée. Les commandes répétées vers le même état conservent les dates et la révision. Une commande JOIN après LEFT ou REMOVED est refusée : un rescan ne doit pas annuler un départ. La réintégration nécessite une commande séparée.

`summarizeParticipants(players)` produit un bilan par état et par agence, basé sur les identifiants stables des documents de session. Il refuse les doublons d'identifiant ou les agences inconnues. `countActiveParticipants(players, agencyId)` fournit le comptage strict pour une intégration ultérieure.

### Anciennes sessions : aucune conversion implicite

Une fiche sans champ `participation` est `UNINITIALIZED`, même avec un UID ou un ancien `claimedAt`. Un bilan peut présenter les états connus avec `needsMigration: true`, mais le comptage strict refuse un ensemble contenant un état non initialisé : il ne faut pas utiliser un total partiel pour pondérer les points. Un champ explicite malformé ou d'une version non prise en charge est refusé.

**Ne pas appeler ce nouveau comptage sur la production ancienne comme si une migration avait eu lieu.** Le lot 03 doit initialiser la participation lors de la création/inscription des nouvelles sessions et préserver explicitement le comportement des anciennes sessions. Toute migration de données réelles reste une action séparée soumise à accord.

### Vérifications

`node --check functions/lib/participation.js` et `node --test tests/participation.test.mjs` exécutés sous Node 22.16.0 : **29 tests réussis, 0 échec, 0 TODO**.

Cas couverts : 35 fiches / 32 inscrites, indépendance du verrouillage et du réseau, détachement/remplacement simulé d'un UID, départs et réintégrations, commandes répétées, états invalides, horodatages, doublons, agences vides, absence de mutation et sérialisation. Les tests importent le vrai module. Le workflow `participation-core.yml` relance ces tests avec les suites de score et du backend existant, sans identifiants Firebase et sans déploiement.

### Ce qui n'est PAS livré par ce lot

- Aucune API d'inscription, de démission ou de reprise de carte ; aucun nouveau bouton.
- Aucune écriture Firestore, migration, modification de Full Cell ou calcul de score réel.
- Le module pur n'authentifie pas un acteur. Les futures API doivent autoriser REMOVE/REINSTATE côté organisateur et JOIN/LEAVE côté joueur possesseur, sans croire un rôle envoyé par le client.
- Les horodatages devront venir du serveur ; la révision et les commandes sans effet ne remplacent ni les transactions, ni la déduplication des requêtes concurrentes ou retardées.
- La révocation d'un ancien terminal et la réparation des dépendances de missions appartiennent aux lots suivants. Les tests de modèle ne certifient pas leur fonctionnement réel.
- L'état ne remplace pas un journal complet : conserver les événements de départ/réintégration lors de l'intégration.

**Prochaine passe : lot 03 uniquement, raccordement du modèle à l'inscription selon les cartes et aux nouvelles sessions, divisible au besoin. Aucun code de cette feuille de route n'est déployé dans `spy-party-b48ad`.**


## Lot 03a — inscription préparée raccordée, mode expérimental uniquement

Le moteur appelle maintenant functions/lib/registration.js depuis createSession et claimAgent. Création opt-in via participationMode: EXPLICIT_V1 (organisateur) ; aucun bouton d'activation n'est encore fourni. Par défaut, et pour les anciennes sessions sans ce champ, le comportement historique est conservé sans migration automatique.

La création initialise toutes les fiches préparées à NOT_JOINED. Le premier claim vérifié les passe à ACTIVE dans une transaction qui relit session, runtime, carte et fiche. Seuls participation, uid et claimedAt sont écrits. Une reprise par le même terminal ne crée pas de nouvelle inscription et ne relance pas de chrono. Un terminal détaché d'un participant actif nécessite une récupération contrôlée (lot 04), pas une place rendue libre. Une démission ou un retrait ne peut pas être annulé par un scan.

Les inscriptions nouvelles sont refusées pendant la pause, après FINISHED et lorsque registrationOpen n'est pas true. Le terminal déjà propriétaire peut relire sa fiche dans ces cas, sans écrire. Les cartes non préparées sont volontairement refusées en mode expérimental : il n'y a aucun remplacement de place dans ce chemin. Le mode historique n'est pas modifié.

Tests : nouveaux cas exercés via les vrais handlers createSession/claimAgent et des doublures Firestore locales, dont 35 fiches et 32 claims. Les résultats exacts sont consignés dans la PR après lecture des logs. Les doubles appels concurrents et les autorisations Firestore réelles nécessitent l'émulateur ; les tests séquentiels ne les prouvent pas.

**Ce sous-lot n'active pas la V2 complète.** playerCount et distribution restent les places préparées. Full Cell, autres collectives, prorata, UI et règles inter-agences ne sont pas encore raccordés au comptage explicite. Ne pas utiliser ce mode pour un événement. Aucun déploiement ni migration de production.

Prochaine passe : **03b seulement**, admission des cartes non présélectionnées, capacité globale et initialisation/liaison des parcours et renseignements sans voler une fiche existante. Ne pas annoncer 03 terminé avant ce raccordement. Les opérations collectives et dépendances restent dans les lots 05/06.


## Lot 03b — cartes non préparées et capacité globale, mode de test

Le chemin EXPLICIT_V1 accepte désormais les cartes maîtresses valides non présélectionnées. Il crée un nouveau document joueur et un document d'objectifs privés ; aucune place ni progression d'autrui n'est transférée ou supprimée. Les dossiers déjà préparés restent compatibles. Le chemin historique sans participationMode est inchangé.

Le nouveau dossier commence à M01, zéro point, aucun contact confirmé ni renseignement acquis. Il réutilise uniquement une liste blanche de paramètres de départ d'un dossier de la même agence (parcours, protocole et réseau de renseignements), jamais son état d'avancement, ses notifications ou ses codes M11. Cette réutilisation peut donner deux parcours identiques : elle préserve les autres attributions, elle ne prétend pas rééquilibrer toutes les colonnes après chaque arrivée.

participantCapacity est fixé à la création, par défaut au maxPlayers serveur (limite 120). Il peut être réduit explicitement par l'organisateur. La prévision playerCount/distribution reste inchangée ; activeParticipantCount et activeDistribution enregistrent les inscriptions réelles. La capacité est vérifiée par lecture du registre explicite, pas en faisant confiance à un compteur fourni par le client. Chaque première inscription modifie la même registrationRevision de session et enregistre un événement JOIN unique dans la transaction. Rescanner sa propre carte est une lecture même à capacité pleine ; un UID ne peut pas réclamer une deuxième carte.

Les nouvelles lectures de carte, session, participants et objectifs précèdent toutes les écritures. Référence vérifiée : https://firebase.google.com/docs/firestore/manage-data/transactions et https://cloud.google.com/nodejs/docs/reference/firestore/latest/firestore/transaction (3 octobre 2026). La concurrence réelle reste à valider sur émulateur ; les tests locaux n'en constituent pas une preuve.

**Limites de ce lot :** pas de boutons UI, pas de récupération organisateur, pas de Full Cell adapté ni de réparation des dépendances après départ. Les objectifs privés d'un nouveau dossier utilisent le réseau initial de session. Leur holderCount mesure les détenteurs actifs au moment de l'inscription et peut être nul : la redistribution/attente d'inscription et les objectifs des anciens joueurs sont encore à traiter au lot 06. Les résumés historiques du réseau ne sont pas recalculés. Les déclencheurs Firestore ne sont pas exécutés par les doublures. Il ne faut donc pas utiliser ce mode pour un événement.

Les sessions expérimentales 03a sans capacité/révision exigent une nouvelle session de test ou une migration séparément approuvée ; aucune migration automatique. L'accès en lecture par leur propriétaire reste possible. Les anciennes sessions de production ne sont pas modifiées.

Validation : tests via les vrais handlers, contrôle de syntaxe et diff ; résultats exacts enregistrés dans la PR après lecture des logs. Aucun déploiement, aucune fusion, aucune donnée réelle touchée.

Prochaine passe : lot 04 uniquement (récupération du terminal par l'organisateur). L'inscription souple est raccordée côté serveur expérimental ; sa recette globale, le réseau de renseignements et l'interface ne sont pas terminés. Ne pas recommencer 03a/03b ni enchaîner tous les lots.


## Lot 04 — reprise contrôlée du terminal, EXPLICIT_V1 seulement

Implémentation : functions/lib/terminal-recovery.js, trois vrais callables raccordés dans index.js, interface organisateur public/terminal-recovery.js et page indépendante public/recover.html. Le dashboard propose une recherche par matricule, la création d'un lien, sa copie et son annulation. Le joueur ouvre ce lien dans son navigateur et confirme explicitement. Aucune réclamation automatique au simple chargement.

L'autorisation est limitée à 10 minutes (choix technique de ce lot), aléatoire 192 bits et à usage unique. Son empreinte SHA-256 seule est stockée dans terminalRecoveries ; le jeton brut n'est pas placé dans les journaux. Le lien utilise un fragment URL, retiré de la barre d'adresse avant authentification. Un nouveau lien remplace le précédent. L'ancien terminal reste lié jusqu'à consommation réussie du lien, sans période où la carte serait libre. Un retry HTTP du même nouveau propriétaire, avant expiration, peut relire le résultat sans seconde mutation.

La transaction relit session active, participation, révision de terminal, preuve, carte maîtresse et autres associations UID. Elle remplace seulement uid et les métadonnées du terminal, consomme l'autorisation et écrit le journal privé. Les références UID des contacts concernés suivent le transfert ; leurs états PENDING/CONFIRMED, interlocuteurs et progression sont conservés. Les scores, compteurs de participation, chronos, missions, renseignements et claimedAt ne sont pas réinitialisés. Une démission/réintégration ou un autre transfert invalide un lien antérieur. Une personne déjà liée à une autre carte est refusée.

Permissions : émission/annulation réservées au claim organizer ; consommation authentifiée avec preuve. Les nouvelles collections restent sous le refus par défaut des règles Firestore existantes, sans API de liste pour les joueurs. Aucun assouplissement des règles. Le transfert ne supprime aucun compte Firebase Authentication.

Références de conception consultées le 3 octobre 2026 : https://firebase.google.com/docs/firestore/manage-data/transactions (lectures avant écritures, retries) et https://firebase.google.com/docs/firestore/security/rules-conditions (autorisation côté serveur indispensable pour le SDK Admin).

### Limites à conserver

Ce lot ne migre pas les anciennes sessions ; récupération réservée au mode expérimental EXPLICIT_V1, READY/RUNNING/PAUSED, participation ACTIVE. FINISHED, LEFT, REMOVED, NOT_JOINED sont refusés. Les étapes Full Cell, départs, prorata et QR sécurisés restent séparées. Le lien est une autorisation confidentielle à transmettre uniquement au bon joueur ; une copie divulguée avant consommation pourrait être utilisée par son détenteur. Ne pas présenter cela comme une vérification d'identité physique.

Tests : vrais handlers avec doublures locales et tests DOM simulé. Ce n'est ni un essai caméra/téléphone, ni un test de concurrence sur émulateur, ni une preuve d'annulation des requêtes de jeu déjà en vol. Les contrôles UID suivants refusent l'ancien terminal ; les informations déjà téléchargées ne peuvent pas être effacées à distance. Les déclencheurs Firestore et les autorisations inter-agences encore ouvertes doivent être vérifiés lors de la recette globale. Aucun déploiement, migration ni fusion.

Résultats exacts et commit final consignés dans la PR après exécution. Prochaine passe : lot 05 uniquement, retrait/démission et adaptation de Full Cell. Ne pas reprendre l'ensemble du chantier.


## Lot 05a — Full Cell pour participants explicites, avant boutons de départ

Sous-division annoncée pour conserver une passe bornée. Ce lot prépare Full Cell ; il **ne fournit pas encore** les API/boutons de retrait ou démission. Ne pas marquer le lot 05 entier comme terminé.

Code raccordé : functions/lib/full-cell.js, dispatch depuis syncFullCellForAgency, capture de l'effectif dans la transaction startSession et réaction ciblée du déclencheur joueur existant. Seules les sessions EXPLICIT_V1 sont concernées. Aucun changement d'interface, règles Firebase, QR, données maîtres ou configurations de déploiement.

Au top départ, chaque agence fige les identifiants des joueurs dont participation.status vaut ACTIVE. Les cartes préparées non réclamées ne bloquent plus M02 ; ni UID, ni présence réseau ne déterminent l'effectif. Un nouveau participant ne s'ajoute pas à une Full Cell déjà engagée. Si une agence est vide au départ, elle reste sans bonus en attente, puis fige son premier groupe non vide lors d'une synchronisation.

Un état LEFT ou REMOVED enregistré est écarté des obligations restantes. Les validations déjà constatées restent dans validatedPlayerIds, les fiches ne sont pas supprimées, et les points personnels ne changent pas. Il s'agit de la réaction de M02 au nouvel état, pas d'une API de départ déjà livrée. Si tous les membres requis partent, 0/0 n'est pas une réussite gratuite. Une fiche du groupe supprimée physiquement provoque une erreur, pas une réduction implicite de l'effectif.

Une M02 terminée ne peut plus être rouverte ni donner à nouveau son bonus. Le bonus collectif reste non pondéré. Résultat de M02, score d'agence, reçu unique agencyAwards/M02-agence et événement de notification déterministe sont écrits dans une même transaction. Le reçu bloque une seconde attribution en cas de remise à ACTIVE accidentelle. Des synchronisations partielles identiques n'écrivent rien.

Aucune progression Full Cell pendant READY, PAUSED, FINISHED ou sur une session qui n'est plus active. Les anciennes sessions sans participationMode conservent le traitement historique ; les sessions de test déjà RUNNING sans capture de groupe exigent une nouvelle session ou migration approuvée, pas une conversion automatique.

Vérifications : nouveaux cas appelant les vrais handlers startSession et déclencheur joueur ainsi que la fonction syncFullCellForAgency, avec doublures Firestore. Tests couvrant 35 fiches/32 inscrits, UID détaché, retardataires, départs simulés, agence vide, non-réouverture, reçu unique, lectures avant écritures et événements répétés. Le TODO sur Full Cell et les places absentes est remplacé par des tests exécutables du mode explicite. Les autres TODO restent ouverts.

Sources techniques consultées le 3 octobre 2026 : Firebase Transactions and batched writes (https://firebase.google.com/docs/firestore/manage-data/transactions) et Cloud Firestore triggers (https://firebase.google.com/docs/functions/firestore-events). Les lectures précèdent les écritures ; aucun effet externe n'est exécuté dans les callbacks de transaction.

**Limites :** pas d'émulateur, de concurrence réelle ou de livraison réelle des événements Firebase ; le déclencheur joueur est appelé explicitement dans les tests, les réactions de toute la chaîne d'agence ne sont pas exécutées de bout en bout. M10/M15/M11, autorisations inter-agences et réseau de renseignements sont inchangés. Un départ pendant PAUSED doit être réconcilié à la reprise par le prochain lot. La version reste réservée aux tests, aucun événement réel.

**Prochaine passe : 05b uniquement**, API authentifiées de retrait/démission, leurs boutons, blocage des actions ultérieures, historique et synchronisation M02 au départ/reprise. Préserver les sessions anciennes. Les réparations des dépendances M11 et contacts/renseignements restent aux lots 06a/06b. Aucun déploiement, fusion ou migration automatique.


## Lot 05b1 — API de départ et contrôles serveur (interface reportée)

leaveSession et removeParticipant sont raccordées uniquement pour EXPLICIT_V1. Confirmation explicite et révision attendue obligatoires. Démission : le propriétaire seulement ; retrait et lecture du registre : organisateur seulement. Les états NOT_JOINED peuvent être retirés sans inventer une inscription. Pas de réintégration dans ce lot.

La transaction relit session active, fiche, événement et registre, puis modifie participation, détache uid, garde la date initiale et le dossier, recalcule les comptes actifs et avance registrationRevision. Un événement participationEvents unique garde la trace du départ. Une répétition par le même auteur de la même opération ne soustrait pas une seconde fois. Les requêtes obsolètes sont refusées.

Full Cell est synchronisée après le départ et à la reprise de la pause. Son reçu empêche le double bonus. Un échec de synchronisation ne fait pas passer un départ déjà enregistré pour un échec : reconciliationPending (ou fullCellPending à la reprise) est retourné explicitement. Le déclencheur joueur peut aussi réconcilier le changement enregistré ; il ne constitue pas une preuve de livraison réelle dans ces tests.

17 callables joueur avec sessionId/playerId ont un contrôle explicite avant traitement, ainsi que la lecture de parcours par token. Les transactions de contacts/infiltration vérifient également les états des participants ; le helper de récompense personnelle refuse une fiche partie. Le détachement UID empêche les contrôles historiques de reconnaître le téléphone comme propriétaire. Les requêtes déjà en vol ne sont pas globalement annulées : recette concurrence et contrôle transactionnel exhaustif restent nécessaires. Les références UID des contacts et les informations déjà téléchargées ne sont pas effacées par ce lot. Les règles générales de lecture inter-agences restent à corriger.

Périmètre UI : aucune interface ajoutée. La tentative de création de public/departures.js a été refusée par les contrôles de l’outil ; elle n’a pas été répétée ou remplacée par une écriture indirecte. Le sous-lot est volontairement borné au serveur plutôt que de contourner ce refus. Les boutons Retirer/Démissionner et le message de terminal fermé restent 05b2.

Tests des vrais handlers avec doubles Firestore. Le total exact et le résultat CI sont consignés dans la PR après exécution. Ni navigateur, émulateur, concurrence réelle, ni recette de toute la chaîne. Aucun déploiement, migration ou fusion. Anciennes sessions : chemin historique inchangé ; les nouvelles API y sont refusées.

Références techniques consultées : Firebase, transactions (lectures avant écritures et répétition des transactions) et callables authentifiés : https://firebase.google.com/docs/firestore/manage-data/transactions ; https://firebase.google.com/docs/functions/callable.

Prochaine passe : 05b2 uniquement, interface et confirmation des départs avec tests. Ne pas annoncer les boutons comme déjà livrés, ni dire que les départs ne peuvent plus bloquer M11 : la réparation des dépendances reste au lot 06.


## Lot 05b2 — interface des départs raccordée, sans changement serveur

Le précédent refus de création du fichier public/departures.js a été réexaminé lors de la nouvelle demande explicite de continuer. La création directe via GitHub a réussi dans cette branche. Aucun appel de départ ni donnée de production n’a été exécuté : seuls du code, des tests et leur documentation ont été écrits.

Dashboard : Actualiser les participants (lecture), sélection explicite par matricule/agence/état, bouton Retirer avec confirmation. Le corps envoyé utilise le playerId et la révision de la liste validée, pas un matricule recalculé. Le montage ne lit ni ne modifie les participants. Une session terminée ne propose pas de retrait ; un changement de session invalide la liste et les réponses anciennes. Les valeurs affichées sont insérées comme texte, jamais comme HTML fourni par les joueurs.

Joueur : rubrique repliable Quitter la partie dans le panneau TERMINAL, distincte de l’abandon de mission et du changement de téléphone. Visible uniquement pour une participation ACTIVE et une session EXPLICIT_V1 READY/RUNNING/PAUSED. Confirmation obligatoire avant leaveSession. Double clic bloqué ; réponse réseau incertaine : nouvelle tentative du même corps confirmé et de la même révision. Aucun passage visuel à LEFT n’est inventé en cas de refus.

Après réponse de départ validée, snapshot LEFT/REMOVED ou refus de lecture de la fiche, le terminal ferme les abonnements et son intervalle, ferme le scanner et retire les commandes. Le refus de lecture est présenté comme une perte d’accès, sans affirmer que le joueur a démissionné. Une panne réseau seule n’est pas un départ. Les callbacks tardifs des abonnements sont ignorés ; les réponses de toutes les anciennes actions en vol ne sont pas globalement annulées. Les données historiques serveur et les cartes physiques ne sont pas effacées.

reconciliationPending est affiché comme un avertissement après départ déjà enregistré. fullCellPending après reprise affiche les agences à vérifier, au lieu de masquer l’avertissement sous Partie reprise. Les dépendances M11 et autres missions restent au lot 06 ; ne pas promettre que tous les départs sont déjà sans effet bloquant.

Vérification : nouveaux tests exécutant le véritable module d’interface avec DOM et réponses callables simulés, plus contrôles de raccordement du client et les tests serveur existants. Résultat exact de CI consigné dans la PR après lecture. Ni navigateur réel, ni téléphone, ni émulateur, ni concurrence Firebase. Ce sous-lot ne modifie pas functions/, firestore.rules, les QR, les données maîtres ou les configurations Firebase.

Aucun déploiement, migration, activation du mode expérimental ou fusion dans main. EXPLICIT_V1 reste réservé aux tests avant recette globale. Point de reprise : lot 06a seulement, dépendances de Flash Transmission après un départ ; ne pas reprendre 01–05 ni enchaîner tous les lots.


## Lot 06a — dépendances de Flash Transmission après un départ

Dans EXPLICIT_V1, les obligations M11 déjà attribuées restent figées. LEFT/REMOVED neutralise la ligne (excused) sans supprimer lieu, tentatives ni validations historiques. Les arrivants et personnes réintégrées après exemption ne sont pas ajoutés à une M11 engagée. Le nombre requis et la validation courante portent sur les participants encore requis. La sélection initiale explicite utilise maintenant participation ACTIVE, pas uid ; la gestion concurrente de cette activation historique reste un TODO séparé.

Si un porteur part, le code attendu de chaque destinataire encore en attente est inchangé. Un autre membre encore requis, distinct du destinataire, devient porteur de secours. Les agents ayant déjà scanné leur poste sont privilégiés ; sinon la notification attend leur scan. Les codes de secours arrivent dans des notifications privées supplémentaires : ils ne remplacent pas flashM11.receivedCode. Une répétition ne recrée pas la notification ni son état non lu. Le départ du remplaçant entraîne une nouvelle réaffectation du même code. Les anciens codes déjà reçus ne sont pas effacés à distance.

Les codes attendus et le journal privé de réaffectation restent sous admin/flashM11_agence ; aucune donnée secrète supplémentaire dans agencyMissions ou le journal public. Chrono, durée et activation d’origine sont conservés. Aucun recalcul rétroactif des scores personnels.

Avec au moins deux participants encore requis, la mission se termine quand leurs validations sont faites ; une clôture par réconciliation utilise un reçu de bonus unique. Avec zéro ou un participant restant, M11 devient FAILED sans bonus, et Checkmate peut continuer avec son renseignement horaire. Une expiration réelle prime sur une réussite apparente. Les M11 terminales sont inchangées. Pause : aucune réaffectation ni récompense avant la reprise. La synchronisation relit la session active et refuse les données incohérentes plutôt que réinitialiser.

Raccordement : départ/retrait et reprise, scan M11 avant/après, vérification d’expiration/réponse, nouveau callback syncFlashDeparturesOnPlayer. Contrôle de participation/propriété relu dans les transactions de scan/réponse. Les avertissements de réconciliation existants mentionnent maintenant Full Cell / Flash Transmission ; le nom fullCellPending reste un alias historique pour la liste d’agences à vérifier.

Tests : vrais handlers et modules avec doublures Firestore ; callbacks explicitement exécutés. Résultats exacts consignés dans la PR après lecture des logs. Ni concurrence réelle, émulateur, navigateur ou téléphone. Le traitement conserve le chemin historique hors EXPLICIT_V1. La course d’initialisation M11, les délais des requêtes déjà en vol, les droits de lecture inter-agences et le routage explicite des QR restent à valider/corriger dans les lots dédiés. Un manque de joueurs AVANT activation reste le comportement NOT_ENOUGH_PLAYERS ; cette passe traite une M11 déjà active.

Références consultées (3 octobre 2026) : https://firebase.google.com/docs/firestore/manage-data/transactions (lectures avant écritures, répétition des transactions) ; https://firebase.google.com/docs/functions/firestore-events (événements potentiellement répétés/désordonnés). Les sources décrivent les garanties Firebase, pas une preuve de validation réelle de notre jeu.

Aucun déploiement, fusion dans main, migration ni donnée réelle modifiée. Le mode de test ne doit pas servir lors d’un événement avant recette globale. Prochaine passe : 06b, dépendances des contacts et renseignements après départ, à scinder mission par mission. Ne pas recommencer les lots précédents ni enchaîner toute la feuille de route.


## Lot 06b1 — contacts après départ (renseignements hors périmètre)

Mode EXPLICIT_V1 uniquement. Les demandes M01/M07 PENDING dont un participant est LEFT/REMOVED sont annulées, notifications en attente neutralisées, références de terminal de ces demandes retirées. Les demandes et les contacts CONFIRMED restent en historique ; aucune validation confirmée ni ancien gain ne disparaît. Une demande CANCELLED ne redevient pas confirmable par un clic ancien, même après réintégration. La recréation d’un nouveau cycle pour la même paire annulée n’est pas implémentée : choisir un autre contact ou intervention organisateur.

Family Reunion : seuil adapté au nombre de contacts réellement possibles, en conservant les authentifications historiques avec les partants. Le seuil ne remonte pas avec les retardataires et ne descend jamais à zéro. Avec deux collègues restants au total, un contact réciproque suffit. Si une validation déjà acquise satisfait le seuil abaissé, la mission est clôturée une seule fois, sans inventer de rencontre ; la synchronisation Full Cell et le prochain chrono personnel sont demandés. La normalisation et le handler réel utilisent le même seuil.

Foreign Contact : si l’agence cible est vide, remplacement par une agence étrangère encore représentée, sans divulguer les identités ; l’objectif reste précis. Priorité à la cible encore viable ; changement équilibré selon les affectations actives. Objectifs déjà terminés inchangés. Confirmation : relecture des deux participations et de l’objectif de l’émetteur dans la transaction ; la récompense éventuelle du destinataire ne s’applique que si sa propre agence cible correspond aussi. Une confirmation réciproque n’est pas automatiquement deux réussites.

**Limite de jouabilité volontairement explicite :** sans collègue et sans aucun contact déjà confirmé, M01 reste en attente affichée (pas de victoire gratuite ni de skip automatique). Sans aucune agence étrangère, M07 affiche une attente et conserve son abandon sans points. L’arrivée d’un participant réévalue la disponibilité. La sortie de secours organisateur pour une personne totalement seule en M01 reste à décider/implémenter ; ce lot ne prétend pas rendre ce cas jouable sans partenaire.

Raccordement : départ/retrait et reprise, nouvelles demandes de contacts, callbacks participation et passage de session à RUNNING. Les changements de téléphone seuls ne déclenchent pas de redistribution. Nettoyage transaction par contact et adaptation transaction par joueur, pas un batch illimité ; chaque transaction relit session active et états actuels avant écriture. Les callbacks répétés ne recréent pas les mêmes notifications. Les nouvelles dépendances sont signalées par l’avertissement commun de réconciliation.

Les tests appellent les vrais handlers avec Firestore simulé, ainsi que le rendu réel des missions. Les résultats exacts sont consignés dans la PR après lecture des logs. Ni émulateur, concurrence réelle, navigateur/caméra/téléphone ou simulation exhaustive de tous les triggers. Les lectures globales d’effectif par joueur restent à mesurer en charge. L’émission M07 historique garde sa structure, et les récompenses de confirmation M07 sont encore traitées après sa transaction (rattrapage possible par nouvelle confirmation, pas de file de tâches automatique). Le prorata n’est pas raccordé ici.

Aucun changement de règles, QR, données maîtres, déploiement ou migration. Les quatre TODO préexistants restent ouverts. Références vérifiées : https://firebase.google.com/docs/firestore/manage-data/transactions et https://firebase.google.com/docs/functions/firestore-events (3 octobre 2026). Ces documents décrivent le service, pas une preuve de recette du jeu.

Arrêt après ce lot. Prochaine passe : 06b2, disponibilité des renseignements après départ, sans refaire les contacts. Garder en suivi la sortie de secours M01 isolé, le renouvellement des paires annulées et la recette concurrente. Ne pas activer le mode expérimental pour un événement avant recette globale.


## Lot 06b2 — disponibilité des renseignements M08 / M09

Périmètre EXPLICIT_V1 et réseaux adaptatifs The Courier / Loose Lips. Les réponses privées et indices attribués ne changent jamais au départ de leur détenteur. Les objectifs en cours ou à venir de participants ACTIVE sont considérés ; les missions COMPLETE/FAILED/ABANDONED/DISABLED et les cartes non inscrites ne créent pas de nouvelle obligation.

Si aucun autre détenteur actif ne permet de poursuivre, le même renseignement est confié à un autre participant actif, distinct des chercheurs et ne possédant pas cet objectif privé. Il est ajouté à confidentialIntel (source M08_NETWORK/M09_NETWORK) et annoncé dans une notification individuelle. Il ne remplace aucun renseignement déjà détenu et ne devient pas un gain de mission. Les joueurs reçoivent uniquement un indice et le nombre de détenteurs autres qu’eux-mêmes, jamais leur identité ni la réponse. Une copie déjà présente évite les nouvelles distributions. Les répétitions conservent les notifications lues ; si le remplaçant part, une réémission distincte est possible.

Les départs, arrivées ou changements de statut M08/M09, le top départ/reprise, ainsi que la soumission de réponse réévaluent les détenteurs. Un UID absent ou changé ne modifie pas la participation. La redistribution ne se produit pas avant le top départ, pendant la pause, après clôture ou dans une session archivée. Après reprise, les réconciliations contacts et renseignements sont toutes deux tentées même si l’autre échoue. Le journal de réémission reste sous admin/intelReissueLedger ; aucune réponse dans un événement public.

Aucun changement des missions, chronos, scores, documents privateIntelObjectives, renseignements acquis comme récompenses ni des états Checkmate par ce réconciliateur. Les tableaux historiques intelNetwork issus de la création restent historiques ; ils ne sont pas recalculés dans ce lot. Le comptage affiché dans la mission est actualisé dans intelObjectives du joueur. Ce n’est pas un traitement des indices de récompense I101/I102/Checkmate ni du LEGACY initial.

**Limite affichée :** si aucun participant ne peut recevoir la réponse sans résoudre son propre objectif (notamment un joueur seul, ou tous les joueurs restants cherchant la même réponse), afficher WAITING_FOR_HOLDER, ne pas inventer une victoire. Une arrivée peut rétablir un porteur. Abandon sans points inchangé. Le champ de réponse reste utilisable : une réponse déjà apprise avant le départ du détenteur reste valide. Les anciennes copies ou connaissances humaines ne sont pas supprimées à distance.

Une transaction bornée à 120 fiches relit runtime, session, registre, objectifs privés et journal avant toute écriture. Elle prépare au plus 120 mises à jour de fiches, 240 notifications et un journal (plafond explicite 400 écritures). Les états incohérents font échouer la réconciliation sans mutation partielle ; aucune migration implicite. La contention et le coût de cette lecture globale restent à mesurer sur émulateur / charge réelle. Les tests simulés ne constituent pas une preuve de concurrence réelle.

Vérifications : vrais handlers et callbacks avec Firestore simulé, véritable rendu des missions sous VM. Les résultats exacts sont consignés dans la PR après lecture de CI. Les risques des requêtes déjà en vol du handler historique submitIntelMission et son ancienne récompense restent à tester en concurrence ; ce lot ne refond pas son atomicité ni le prorata.

Références Firebase consultées le 3 octobre 2026 : https://firebase.google.com/docs/firestore/manage-data/transactions (lectures avant écritures, transactions répétées) et https://firebase.google.com/docs/functions/firestore-events (livraison potentiellement répétée et désordonnée). Ces sources décrivent le service, pas la validation de notre jeu.

Aucun déploiement, fusion, migration, changement de QR, règle Firestore ou données maîtres. EXPLICIT_V1 reste réservé aux tests. Prochaine passe bornée : lot 07, respecter la mission choisie lors du scan ; ne pas reprendre les lots 01–06b2. Conserver les limites M01 isolé, paires annulées, indices finaux acquis, droits inter-agences, manque d’effectif avant M11 et double activation dans la recette globale.


## Lot 07 — scan affecté à la mission choisie

Le bouton de mission transmet son identifiant au serveur avec l’identité capturée à l’ouverture du scanner. Les callbacks d’un ancien scanner et les doubles validations locales sont ignorés. QR ouvert par la caméra habituelle : appel de lecture getScanMissionChoices puis choix explicite, même s’il ne reste qu’une mission. Aucun QR ne fournit lui-même une mission ou une agence à autoriser. Le vieux validateur automatique parallèle de build 0.8 est désactivé ; runPlayer reste l’entrée normale.

scanLocation vérifie session RUNNING, propriété/participation et mission scannable disponible avant de journaliser le scan. En EXPLICIT_V1, un identifiant de mission manquant est refusé sans validation. Pour compatibilité seulement, une session historique avec un ancien client sans mission conserve son ancien chemin ; tout client fournissant missionId utilise le routage ciblé. Un scan personnel ne lance pas les processeurs M10/M15/M11, et un scan collectif ne passe pas par les processeurs personnels. Les effets normaux de réussite (mission suivante, ouverture de chaîne) ne sont pas supprimés.

M03/M06/M10 vérifient le lieu configuré ; M04 utilise ses postes D03/D10 et conserve son contrôle d’ordre ; M05 conserve l’ordre de Safe Route ; M13 et M15 conservent leurs contrôles des points autorisés et doublons. M11 exige l’affectation du participant et son poste. M12 et les missions de contacts/renseignements ne sont pas des missions de scan de lieu. Une mission verrouillée/terminée/désactivée ou une requête devenue obsolète n’entraîne aucune sélection automatique d’une autre mission.

Le nouvel endpoint de choix est une transaction en lecture seule, renvoyant seulement identifiant, nom et portée des missions du joueur. Aucun changement de chrono, score, mission, log ou réseau de renseignements à son ouverture. Les instructions M11 sur le scan renvoient vers les Alertes et l’échange des codes, pas vers un code affiché sur place.

Limites : pas encore de suppression de saisie manuelle ni de jetons opaques pour les lieux (lot 08) ; cette passe n’est pas une preuve de présence physique. Le routage et le choix sont contrôlés, mais l’ensemble du scan n’est pas une transaction globale. Les fonctions de traitement conservent leurs séquences et leurs courses historiques, dont Safe Route et le démarrage des chronos. Une vérification supplémentaire empêche le processeur de course de choisir une mission personnelle différente si son état change. Recette concurrence, caméra et navigateur réel à effectuer séparément. La génération de requête client n’annule pas une requête déjà engagée au serveur.

Tests des véritables handlers scanLocation/getScanMissionChoices, processors réels pour les cas personnels, espions pour vérifier l’exclusion des autres processeurs ; tests du client avec DOM/VM simulés. Chiffres réels et résultats CI consignés dans la PR après exécution. Références consultées le 3 octobre 2026 : https://firebase.google.com/docs/functions/callable et https://firebase.google.com/docs/firestore/manage-data/transactions. Les garanties du SDK ne constituent pas une recette du jeu.

Aucune fusion dans main, migration, opération Firebase ni modification des QR/règles/données maîtres. EXPLICIT_V1 reste réservé aux tests. Point de reprise : lot 08a, contrôle serveur des QR de lieux ; puis 08b, interface et QR à remplacer. Ne pas reprendre 01–07, ni enchaîner tous les lots.


## Lot 08a — preuve opaque des QR de lieux, serveur uniquement

Le mode de session locationQrMode=OPAQUE_V1, lié à locationQrSetId, est opt-in et réservé à EXPLICIT_V1. createSession valide le jeu privé et une empreinte active pour chaque lieu actif AVANT les écritures. Les anciennes sessions et les nouvelles sessions sans ces champs restent inchangées : aucune migration ou activation silencieuse. Le mode demandé par un joueur n’a aucun pouvoir ; le serveur relit les champs persistés dans la session.

Contrat d’appel : scanLocation et getScanMissionChoices exigent locationId et locationToken, en plus de l’identité et du missionId choisi lors de la validation. Le token a le format L1_ suivi de 64 caractères hexadécimaux minuscules, générés avec 32 octets aléatoires cryptographiques. La casse et le contenu du token ne sont pas normalisés. Un identifiant D02 seul, un token d’un autre lieu, un hash envoyé à la place du token, un faux mode client ou un jeu de QR différent sont refusés avant log LOCATION_SCAN et processeurs de mission.

Le jeu est dans locationQrSets/{setId} (schemaVersion:1, enabled:true), ses empreintes dans credentials/{locationId} (schemaVersion:1, enabled:true, locationId, sha256). Seul le hash SHA-256 doit être stocké ; le token brut est destiné au QR imprimé. Les règles actuelles refusent par défaut ce chemin aux clients, même organisateurs : tout futur provisionnement doit passer par un outil serveur autorisé et testé. Ce lot ne crée aucune donnée réelle et n’ajoute aucun endpoint de lecture du registre. Les noms/emplacements et le setId ne sont pas secrets ; les tokens le sont.

Les preuves, la session, le propriétaire et la mission sont lus dans la même transaction de sélection en lecture seule. Ouvrir les choix ne consomme rien. Le scan valide la preuve à nouveau ; désactiver un jeu/un lieu/une empreinte, changer le hash ou le jeu de la session invalide le prochain contrôle. Aucun cache d’autorisation. Les erreurs, logs de gameplay et réponses n’incluent ni token ni empreinte ; la réponse de lieu utilise une liste blanche, pas un spread des données maîtres.

Helper createCredential pur disponible pour le lot 08b : génère un token et un record contenant son empreinte, sans écrire ni journaliser. Aucune clé de production dans le dépôt. Les tests utilisent volontairement des credentials prévisibles marqués UNIT TEST ; ne jamais les utiliser pour les événements. Les tokens ne sont pas à usage unique : plusieurs agents doivent pouvoir scanner le même lieu. Le contrôle prouve la connaissance du QR, PAS la présence physique. Une photo ou un partage d’un QR reste utilisable ; aucun faux gage anti-triche total.

L’ensemble d’un scan n’est toujours pas une transaction globale. Une révocation après le contrôle, alors que le processeur est déjà en cours, n’annule pas rétroactivement cette requête. La préparation historique de session n’est pas rendue atomique avec les jeux de QR : une révocation entre sa vérification et l’écriture peut créer une session protégée non jouable ; les prochains scans échouent fermés. Recette sur émulateur et tests de concurrence/règles restent nécessaires. Ne pas affirmer que les contrôles de règles ont été exécutés sur Firebase.

Tests : vrais handlers scanLocation, getScanMissionChoices, createSession avec doubles Firestore ; validation, révocation, changement de jeu/lieu, non-divulgation, compatibilité, conservation de Safe Route et refus sans mutation. Résultats réels dans la PR après lecture de CI. Pas de navigateur, caméra, téléphone ni émulateur dans ce lot.

**Suite 08b obligatoire avant utilisation :** provisionnement contrôlé d’un jeu de 10 QR, génération des affiches/URL avec locationToken, parsing et transport du token côté client, suppression de saisie manuelle, configuration organisateur. Le client actuel n’envoie pas encore de preuve ; ne pas activer OPAQUE_V1 pour une soirée. Aucun changement public/, QR, données maîtres, règles ou config Firebase ; aucune fusion, migration ni déploiement.

Références techniques vérifiées le 3 octobre 2026 : Node.js crypto (randomBytes, createHash, timingSafeEqual) https://nodejs.org/api/crypto.html ; Firebase transactions https://firebase.google.com/docs/firestore/manage-data/transactions ; règles https://firebase.google.com/docs/firestore/security/rules-structure. Ce sont des références de service, pas une recette de notre jeu.

Arrêt après 08a. Prochaine passe : 08b, à scinder en provisionnement et interface/QR si nécessaire. Repartir de cette branche après vérification et ne pas recommencer les lots 01–08a. Les autres problèmes (droits inter-agences, M11 concurrente, cas M01 isolé, reprise des paires annulées, indices finaux et prorata) restent ouverts.


## Lot 08b1 — préparation hors ligne et installation contrôlée des empreintes

Nouveaux handlers réellement enregistrés : getLocationQrPreparation (lecture du catalogue) et installLocationQrSet (création d’un nouveau jeu privé). Le rôle organizer est obligatoire. Le projet est lu depuis FIREBASE_CONFIG côté serveur. Par défaut, un document config/locationQrProvisioning absent ou non activé interdit ces opérations ; il faut enabled:true et le même projectId. Aucun document de ce type n’a été créé en production dans cette passe.

La préparation relit les dix lieux actifs D01–D10 et leurs noms, sans révéler les autres champs des lieux ni les clés d’autres jeux. Le descripteur contient le projet, le domaine Firebase par défaut et l’empreinte du catalogue. Le module pur location-qr-pack produit dix contenus de QR distincts, leurs URL et une sauvegarde privée. Les preuves sont dans #locationToken=... tandis que ?loc=D02 garde le lieu. Le parseur/effacement du fragment et son envoi au serveur sont à raccorder dans 08b2. Les URL produites ne sont donc pas encore utilisables avec l’interface actuelle.

Séparation des données : location-qr-pack.private.json garde les vrais tokens, noms et URL à réimprimer ; location-qr-manifest.json ne contient que le manifeste d’installation (projet, jeu, empreinte du catalogue et dix hashes) et son empreinte. La création du manifeste revalide intégralement le backup. Les champs inattendus, tokens bruts dans un manifeste, clés répétées et mauvaises URL sont refusés. Aucun contenu généré pour une vraie partie n’est enregistré dans GitHub, les tests ni public/.

Outil tools/prepare-location-qr-pack.cjs hors ligne : --catalogue <descripteur.json> --set-id <nouvel-identifiant> --out-dir <nouveau-dossier-hors-dépôt>. Il ne charge pas Firebase et ne se connecte à aucun service. Il crée exclusivement un nouveau dossier (0700) et deux fichiers (0600 sous POSIX), refuse l’écrasement et les sorties vers le dépôt/Hosting, y compris via un lien symbolique parent. Les deux noms de fichiers sont ajoutés à .gitignore en défense complémentaire. Le dossier doit être conservé en lieu sûr : perdre le backup ne permet pas de reconstruire les tokens depuis les hashes. Les permissions Windows et les sauvegardes système sont à valider séparément.

Installation : le serveur accepte uniquement un manifeste hash-only, son empreinte, privateBackupSaved:true et la confirmation exacte INSTALL <projectId>/<setId>. Cette déclaration de sauvegarde est un garde-fou d’ergonomie, pas une preuve que le fichier est réellement sauvegardé. L’outil CLI NE lance PAS cette installation. Un futur écran organisateur fera ces étapes distinctement (08b2). Le serveur relit autorisation, catalogue, parent, credentials et historique avant toute écriture.

Une transaction crée le parent locationQrSets/{setId}, dix credentials et un journal privé locationQrProvisioningEvents/{setId}, soit douze écritures. Aucune session, runtime, carte agent, lieu, mission ou score n’est modifié. Répéter exactement la même installation avec le même organisateur est une lecture si tout est intact. Un jeu révoqué/partiel/modifié, un changement de catalogue, des enfants orphelins ou un historique existant interdisent le remplacement. Pour de nouvelles preuves, créer un nouveau jeu ; aucune rotation en place, réactivation ou changement automatique de partie.

Limites de ce sous-lot : dix lieux actifs obligatoires ; seulement les domaines par défaut <projectId>.web.app ou <projectId>.firebaseapp.com, pas de domaines personnalisés/multi-sites. Aucun rendu graphique PNG/PDF/A6 ni affiche finale dans cette passe : ce sont les contenus des futurs QR et leur backup. Aucune émission de tokens par une Function avec risque de réponse perdue : les tokens sont sauvegardés localement avant envoi de leurs empreintes. La photo/recopie d’un QR reste possible ; il ne prouve pas la présence physique.

Tests : module de préparation réel, vraie commande Node hors ligne avec répertoire temporaire, vrais handlers dans le chargeur Firebase simulé ; installation suivie d’un appel au vrai getScanMissionChoices du lot 08a. Chiffres exacts et logs CI consignés dans la PR après exécution. Les fichiers temporaires ne sont pas publiés comme artefacts. Pas d’émulateur, concurrence réelle ou règles exécutées dans cette passe. Le chemin du nouveau journal est couvert par le refus client par défaut des règles lues, sans modification de ces règles.

Références primaires consultées le 3 octobre 2026 : Firebase transactions (lectures avant écritures et répétitions) https://firebase.google.com/docs/firestore/manage-data/transactions ; environnement FIREBASE_CONFIG https://firebase.google.com/docs/functions/config-env ; Node crypto/fs pour la génération et les modes POSIX https://nodejs.org/api/crypto.html et https://nodejs.org/api/fs.html. Références de service, pas preuve de recette du jeu.

Aucun déploiement, fusion dans main, création de config/QR réels, export de données de partie ou migration. Ancien jeu et cartes physiques inchangés. EXPLICIT_V1/OPAQUE_V1 restent réservés aux tests. Prochaine passe : 08b2, transport du fragment dans le scanner et suppression de la saisie manuelle, puis écran organisateur/rendu des QR à subdiviser si nécessaire. Ne pas refaire les lots précédents. Les autres TODO (prorata, droits inter-agences, M11 concurrente et cas isolés) restent ouverts.


## Lot 08b2 — transport du QR de lieu côté client, sans saisie manuelle

Un module location-qr.js est chargé dans le head avant Firebase/app. Il capture le fragment #locationToken en mémoire, puis le retire avec history.replaceState. Pas de stockage local/session, de token en DOM, de journal client ou de nouvelle URL de retour contenant la preuve. Le QR de carte agent ?t= reste séparé et son identité n’est pas réécrite par la preuve de lieu. Un lien combinant carte et lieu ou des paramètres ambigus est refusé avant l’authentification applicative. Un échec de suppression du fragment interdit son traitement.

Le parseur transporte locationId ET locationToken, sans changer la casse ni tronquer la preuve. Il accepte les URL générées au lot 08b1 et les anciens QR de lieu sans preuve pour compatibilité serveur. Un token présent mais mal formé, multiple ou mis dans la query n’est jamais transformé en scan Dxx seul. Seule l’origine courante ou son alias Firebase du même projet est acceptée, en HTTPS et au chemin / ou /index.html. Domaines personnalisés croisés/multi-sites et anciens liens exotiques ne sont pas devinés. Un QR imprimé ne donne pas sa mission : le choix du lot 07 reste obligatoire.

Scanner intégré : le résultat complet décodé accompagne la mission capturée à son ouverture. QR ouvert avec la caméra habituelle : la preuve reste en mémoire pendant l’authentification, l’appel de choix puis l’appel de validation. Les deux endpoints reçoivent le même token ; aucune preuve dans le texte du choix ou du résultat. Rechargement après nettoyage : la preuve n’est pas reconstruite depuis le stockage, il faut rescanner le QR physique. Ne pas revendiquer un effacement de l’historique de l’application caméra, de la mémoire du navigateur ou de données déjà copiées.

Le formulaire et le bouton de saisie manuelle sont supprimés pour les lieux, y compris lorsque la caméra est refusée/absente. Le secours de carte agent reste distinct ; les champs de réponses, matricules, codes M11 et Checkmate sont inchangés. Navigation inférieure inchangée. Les callbacks d’un ancien scanner sont ignorés, et une caméra accordée après fermeture de la fenêtre est arrêtée sans ouvrir un lecteur périmé.

Limites : le serveur OPAQUE_V1 n’est pas activé par cette passe et aucun jeu réel n’est installé. Les anciennes sessions restent compatibles avec les QR sans preuve ; supprimer le champ seul n’y constitue pas un contrôle anti-triche serveur. Un vrai QR photographié/partagé reste utilisable. Les tests de transport/parser et vrais points d’entrée client utilisent VM/DOM/API/caméra simulés, pas une caméra physique, Firebase concurrent ni une recette globale. Les contrôles serveur précédents sont relancés sans modification.

Références consultées le 3 octobre 2026 : MDN URI Fragment (non envoyé lors de la requête HTTP initiale), History.replaceState (suppression sans navigation) et MediaDevices.getUserMedia (promesse/autorisation caméra) : https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment ; https://developer.mozilla.org/en-US/docs/Web/API/History/replaceState ; https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia. Ce sont des références API, pas une preuve de recette sur téléphone.

Aucun changement de functions/, firestore.rules, QR imprimés, données maîtres ou configuration Firebase. Aucune fusion, migration, activation OPAQUE_V1 ni opération Firebase. Prochaine passe : 08b3, écran organisateur de préparation/installation et rendu des QR à subdiviser si nécessaire. Conserver les autres chantiers ouverts (prorata, droits inter-agences, double activation M11, cas isolés et indices finaux). Ne pas reprendre 01–08b2.


## Lot 08b3a — panneau organisateur des QR (rendu imprimable séparé)

Périmètre : interface organisateur de préparation/installation uniquement. Nouvelle rubrique repliable QR de lieux sécurisés dans le dashboard, utilisant le compte organisateur et le projectId Firebase configuré. Aucun nouvel endpoint serveur. Aucune création de session, liaison à la partie active, activation du gate ou génération à l’ouverture de l’écran. Le montage ajoute son dispose aux nettoyages organisateur pour vider l’état en mémoire au changement de compte.

Parcours : Lire les dix lieux via getLocationQrPreparation, choisir un nouvel identifiant de jeu, préparer les clés dans le navigateur, demander le téléchargement du paquet privé, rouvrir ce fichier localement et confirmer sa conservation. La relecture vérifie les dix clés/URL et le manifeste calculé contre le paquet courant et le catalogue du projet ; une autre sauvegarde du même nom/jeu mais avec des clés différentes est refusée. Une sauvegarde antérieure du préparateur CLI peut aussi être reprise sans générer de nouvelles clés.

Adaptateur Web Crypto du format 08b1 : 32 octets aléatoires par token, SHA-256 pour les empreintes, validations strictes, aucune source aléatoire de repli. Les tests comparent les paquets/manifests aux vrais modules Node. Les clés ne sont ni affichées dans le DOM, ni mises au presse-papiers, ni envoyées au serveur de préparation/installation, ni stockées dans localStorage/sessionStorage. Le paquet privé téléchargé contient les clés en clair : à conserver hors dépôt, Hosting et partage public. .gitignore reçoit le motif des nouveaux noms. Contrairement au CLI, un navigateur ne peut imposer le dossier choisi ni les permissions du fichier.

Un clic de téléchargement n’est pas présenté comme une sauvegarde validée. L’installation reste bloquée tant qu’un fichier privé cohérent n’a pas été relu et la conservation confirmée. La phrase INSTALL <projet>/<jeu> puis la confirmation finale précèdent le seul appel de mutation installLocationQrSet, qui reçoit uniquement manifeste hash-only, empreinte, confirmation et privateBackupSaved. Le serveur demeure le contrôle d’autorisation ; le gate du lot 08b1 n’est ni ouvert ni contourné par ce panneau.

Double clic bloqué. Réponse réseau incertaine : demande exacte conservée, génération/import/réinitialisation bloqués, reprise de la même installation uniquement. Réponse serveur definitive négative : pas de succès simulé ni remplacement forcé. Réponse réussie vérifiée (projet/jeu/dix lieux/sessionChanged:false) : message installé ou déjà installé, aucune association automatique à une partie. Les erreurs d’API sont traduites depuis un code connu sans afficher un message brut pouvant contenir un secret.

Fermeture du panneau ou changement de compte : aucune réponse tardive ne réactive l’ancien état. Les liens blob temporaires sont révoqués après délai ou dispose. Une alerte beforeunload protège le travail local non encore installé sans garantir qu’un navigateur mobile la présentera. La relecture prouve seulement qu’un fichier cohérent a été présenté à ce moment-là, pas qu’il sera conservé ou sauvegardé durablement. Le nettoyage des références n’est pas un effacement sécurisé de la mémoire ou des téléchargements.

Tests exécutant les vrais modules navigateur sous VM/DOM/API simulés avec Web Crypto réel de Node. Aller-retour testé avec le vrai module Node de préparation ; flux navigateur vers le vrai module serveur de provisionnement avec Firestore simulé, incluant réponse perdue après commit et reprise sans deuxième écriture. Chiffres exacts et checks finaux dans la PR après lecture de logs. Aucun navigateur réel, téléchargement physique sur Android/Windows, émulateur Firebase, contrôle exécuté des règles ni concurrence réelle ; la recette reste à faire.

Références primaires consultées le 3 octobre 2026 : MDN getRandomValues https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues ; SubtleCrypto.digest https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest ; URL.revokeObjectURL https://developer.mozilla.org/en-US/docs/Web/API/URL/revokeObjectURL_static. Ce sont des contrats API, pas une preuve de recette du jeu.

Aucun changement du code functions/, règles Firestore, données maîtres, QR imprimés ou configuration Firebase. Aucun appel aux endpoints réels, installation réelle de QR, migration, déploiement ou fusion dans main. EXPLICIT_V1/OPAQUE_V1 restent réservés aux tests. **Pas encore de rendu graphique imprimable, ni de sélecteur d’activation pour créer une session sécurisée dans le dashboard.** Ces étapes sont séparées pour ne pas coupler installation et bascule d’une partie.

Arrêt après 08b3a. Prochaine passe : 08b3b, rendu imprimable à partir du paquet privé déjà sauvegardé, sans régénérer les clés ni modifier une session ; puis choix explicite de mode/jeu pour les nouvelles sessions dans une étape validée séparément. Ne pas recommencer les lots précédents ou enchaîner tous les chantiers. Conserver les sujets ouverts (prorata, droits inter-agences, double activation M11, cas isolés et indices finaux).


## Lot 08b3b — impression locale des QR depuis la sauvegarde privée

Lien IMPRIMER / RÉIMPRIMER LES QR SAUVEGARDÉS ajouté au panneau organisateur. Ouvre qr-print.html dans un onglet séparé sans clé, jeu ou fichier dans l’URL. La page ne charge ni Firebase ni app.js, ne reçoit aucun privilège du dashboard et n’effectue aucune opération de partie. Elle n’a besoin que du fichier privé local. Pas d’affirmation que le jeu est installé : le projet et le jeu sont affichés pour vérification humaine.

La sauvegarde passe par le validateur réel qr-pack-client.readBackup du lot précédent. Les liens EXACTS et leurs clés existantes sont encodés, sans prepare() ni getRandomValues. L’encodeur local qrcode-generator de Kazuhiko Arase (blob vérifié df13f829bf41f36b82f0ed85751ed3b4c39cfeb8, MIT) produit une matrice, avec correction Q et bordure blanche de quatre modules. Le décodeur indépendant jsQR déjà présent relit chaque matrice et compare le contenu au lien sauvegardé avant tout rendu. Erreur sur une fiche : aucun ancien aperçu imprimable n’est conservé.

Rendu vectoriel noir/blanc sans décoration dans le symbole, QR de 72 mm bordure comprise, nom exact du lieu, identifiant Dxx et référence du jeu/projet. Disposition A6 105×148 mm : une fiche par page. Disposition A4 : quatre A6 sur 210×296 mm, dix fiches sur trois feuilles ; sélection possible pour réimprimer un seul lieu. Le nom reste intégral (y compris noms longs), rendu comme texte et jamais comme HTML. Les textes d’instruction sont distincts des indices du jeu ; aucun nouveau visuel de mission existant n’est remplacé.

Le bouton demande le dialogue natif d’impression / enregistrement PDF après choix des lieux, de la disposition et confirmation. Aucun téléchargement PDF automatisé, pas de succès d’impression inventé après retour du dialogue. Les réglages matériels (format, échelle 100 %, marges nulles, recto, sans en-têtes/pieds de page) doivent être vérifiés. Contenu utile à 7 mm des bords, cadre à 3 mm. La page d’aperçu et le PDF représentent des secrets scannables : ne pas distribuer la planche aux joueurs. Les clés ne figurent pas en texte ni comme liens dans le PDF mais restent naturellement récupérables en scannant les graphismes.

La page fixe connect-src none et n’a pas de stockage local/session, log de secret ou service externe de QR. Les scripts/styles locaux sont chargés avant lecture du fichier ; cette isolation ne retire pas une extension de navigateur ni les copies sauvegardées ou imprimées. Clear/pagehide invalide les résultats tardifs et retire les matrices de la page, sans garantie d’effacement sécurisé de la mémoire, des captures ou du spool imprimante. Le back-forward cache d’un navigateur peut nécessiter de recharger cette page fermée avant de réimporter.

Vérifications : vrais encodeur/décodeur, validation de backup et rendu SVG dans les tests. Les dix graphismes SVG sont rasterisés puis décodés indépendamment et comparés au lien complet d’origine. Dom/API impression simulés pour confirmations, changements de sélection, fichiers invalides, chargement tardif et fermeture. Les chiffres exacts CI sont consignés dans la PR après lecture, pas déduits du nombre de tests. La recette du dialogue d’impression sur Android/Windows et le scan de véritables feuilles restent nécessaires ; ne pas confondre décodage numérique et test papier.

Références primaires consultées le 3 octobre 2026 : code et licence Arase ci-dessus ; MDN Printing https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Media_queries/Printing ; @page size https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40page/size. Aucune police externe, aucun partage de police, aucun paquet réel de production créé ou importé.

Aucun changement functions/, règles, config Firebase, anciennes cartes/affiches, données maîtres ou partie active. Aucun déploiement, migration, installation de clés réelles ni fusion dans main. EXPLICIT_V1/OPAQUE_V1 restent à tester globalement. Prochaine passe : choisir explicitement le mode et le jeu de QR pour une NOUVELLE session, sans bascule d’une partie en cours, puis lot 09 prorata selon la feuille de route. Ne pas reprendre 01–08b3b. Les sujets ouverts (droits inter-agences, M11 concurrente, effectifs isolés, paires annulées, indices finaux) restent ouverts.


## Lot 08b4 — choix explicite des modes pour une nouvelle session

La zone Nouvelle partie est raccordée au panneau session-creation.js. Lecture explicite de getNewSessionOptions, puis choix Historique (par défaut), Test inscriptions souples avec QR existants, ou Test inscriptions souples et QR sécurisés. Les modes de test nécessitent une confirmation dédiée, une capacité maximale au moins égale à la prévision et, pour OPAQUE_V1, le choix explicite d’un jeu déjà installé ainsi que la vérification des impressions. Aucun bouton n’active un mode dans une session existante ni le gate de provisionnement.

La liste de jeux est réservée à l’organisateur. Elle vérifie le projet serveur, l’état actif des jeux et leurs dix empreintes, l’empreinte du manifeste et le catalogue courant des lieux. Elle n’envoie que les identifiants de jeux et le nombre de lieux, aucun token, hash ou secret. Liste bornée à 50 jeux ; au-delà, refus explicite plutôt qu’une sélection partielle silencieuse. La lecture ne génère, installe, révoque ni imprime aucun QR.

Protection commune au véritable createSession, y compris aux anciens clients : une session référencée READY/RUNNING/PAUSED bloque toute nouvelle création. Il faut la terminer explicitement avec Stop / Terminer (désormais accessible aussi avant top départ). Une référence incohérente bloque également. Les données de l’ancienne session ne sont pas mises à jour, migrées, déplacées ou supprimées ; après FINISHED, seul runtime/active bascule vers la nouvelle session READY.

Le plan de création existant (dossiers, parcours, renseignements, scores initiaux) est conservé, mais sa publication passe par une transaction relisant la référence active et la nouvelle identité avant d’écrire. Une demande moderne inclut un identifiant de requête opaque, le projet, le mode, l’ancienne référence attendue et une confirmation. Son reçu dans sessionCreationRequests est écrit dans la même transaction. Répéter la demande identique du même organisateur renvoie la session déjà créée, même si le top départ a eu lieu entre-temps. Des arguments modifiés sous le même identifiant sont refusés. Les vieux clients n’ont pas ce reçu, mais le garde de session active empêche de remplacer la session READY obtenue.

La transaction finale vérifie à nouveau les limites d’effectif et, pour SECURE, le jeu exact installé et son catalogue. Une révocation ou une modification après affichage des options ou durant la préparation empêche la publication. Un identifiant de session déjà présent n’est pas écrasé. Le buffering de préparation reste borné à moins de 400 écritures et est limité à la nouvelle session et runtime ; les 120 dossiers sont couverts par tests. Les modifications concurrentes du catalogue d’agents/intel ou des paramètres de missions ne sont pas globalement verrouillées par cette passe.

UI : le choix et les acknowledgements sont affichés avant confirmation finale du projet, de l’effectif et du jeu. Double clic bloqué ; réponse incertaine conserve exactement la demande et désactive les changements de mode tant que le résultat reste inconnu. Pas de succès inventé pour une réponse d’un autre mode/jeu. Aucun top départ envoyé. Un changement de compte ferme le panneau ; le passage de session invalide une sélection devenue ancienne. La requête en attente reste seulement en mémoire : après rechargement, relire l’état existant avant toute action. Aucune partie supplémentaire n’est créée automatiquement pour reprendre.

Tests du vrai createSession et endpoint de lecture avec Firestore simulé ; mode/confirmation, conservation de l’archive, bloqueurs READY/RUNNING/PAUSED, double création, réponse perdue, révocation entre préparation et commit, conflit d’identifiant et rollback simulé. Tests de l’interface réelle sous DOM/API simulés. Résultats CI exacts enregistrés dans la PR après lecture. Ces tests ne constituent pas une preuve de concurrence sur Firebase réel ou de recette navigateur/téléphone. Références consultées le 3 octobre 2026 : https://firebase.google.com/docs/firestore/manage-data/transactions et https://firebase.google.com/docs/functions/callable.

Aucune création de session réelle, appel Firebase, installation/génération de nouveaux QR, migration, déploiement ou fusion dans main. Pas de changement des règles Firestore, des données maîtres, des identités d’agents ou configurations Firebase. Les modes EXPLICIT_V1/OPAQUE_V1 demeurent expérimentaux : aucune soirée avant recette globale. Les paramètres et clés de mode ne sont jamais choisis pour une partie réelle dans cette passe.

Arrêt après 08b4. Prochaine passe : lot 09a, raccordement du prorata à un chemin de gain borné, avec journal et protection contre double gain ; étendre ensuite mission par mission. Ne pas refaire les lots 01–08b4. Sujets ouverts : droits inter-agences, concurrence de M11, M01 isolé, paires annulées, indices finaux, vérifications sur émulateur/navigateur/téléphones et impression réelle.


## Lot 09a — premier gain au prorata : Dead Drop / M03 uniquement

Le calculateur pur du lot 01 est raccordé à completePersonalMission pour M03 en EXPLICIT_V1 (avec ou sans QR sécurisés). Le scan réel fournit l’UID de l’appelant au helper ; la nouvelle voie relit participation, propriété, session active et lieu de M03 avant récompense. Les autres gains gardent strictement leur voie actuelle. Les sessions historiques sans participationMode restent non pondérées. Aucun nouveau paramètre client ne décide du nombre de participants ni du montant.

Formule inchangée : points personnels bruts, contribution agence = points personnels / participants ACTIVE de cette agence × 10. L’effectif provient des fiches de la même agence, pas des caches de session, du nombre de cartes préparées ou des UID. Un téléphone déconnecté/libéré ne sort pas un ACTIVE ; NOT_JOINED/LEFT/REMOVED sont exclus. Registre incomplet ou score manquant/invalide : refus, sans migration ni total inventé. Le calculateur n’arrondit pas le montant stocké ; seuls les points présentés dans le message M03 sont arrondis à deux décimales.

Transaction unique : fiche joueur (réussite M03 et points personnels), score d’agence (score et personalPoints, qui représente sa contribution issue des missions personnelles), reçu personnel et événement de réussite déterministe. Le champ agencyBonus et les autres champs de score ne sont pas modifiés. Aucun autre dossier, indice, chrono courant ou état collectif ne change par l’attribution. L’ouverture normale de la mission suivante reste demandée après commit ; une erreur est signalée séparément (nextMissionPending) sans prétendre que les points n’ont pas été attribués.

Reçu sous sessions/{sessionId}/personalAwards/M03-{playerId} : politique/version, montant brut, points personnels, points agence, effectif au gain, référence 10, révision de participation, horodatage et totaux avant/après. Répétition : montants historiques renvoyés, sans recalcul avec le nouvel effectif ou la nouvelle configuration. M03 remise à ACTIVE malgré un reçu : refus du deuxième paiement, correction organisateur requise. M03 déjà complète sans reçu (ancien gain) : aucune conversion rétroactive et aucun nouveau reçu ou point fabriqué. L’événement PRORATA_M03__joueur est écrit avec la récompense, pas via un log externe susceptible d’être répété.

Les changements de participants n’actualisent pas les anciens reçus. Les nouvelles réussites voient le nouvel effectif dans leur transaction ; la lecture du document session se combine aux écritures de révision existantes des inscriptions/départs pour détecter un changement concurrent. Les tests de callback rejoué ne simulent qu’un abandon/recalcul contrôlé ; il faut une recette réelle de concurrence sur émulateur avant de garantir les comportements du service.

**Portée à ne pas sur-vendre :** seul M03 est intégré. M01, M04/M05/M06/M07/M08/M09/M13, les bonus collectifs et les transferts/vols d’Infiltration restent sur leurs traitements précédents. Le score global de cette branche est donc temporairement mixte : contributions M03 pondérées et autres contributions brutes. Ce n’est pas encore un classement global équilibré prêt pour une soirée. Le module scoring.js du lot 01 et les règles Firestore ne sont pas changés. Pas de nouvelle migration, bascule globale ou configuration de tarification.

Vérifications : nouveaux tests passant par le vrai scanLocation et le vrai completePersonalMission, avec Firestore simulé ; équivalence 8/10 participants, fractions, effectif changé, reçu conservé, montant client falsifié, états/UID/requêtes périmés, zéro, valeurs invalides, rollback et callback rejoué. Les anciens tests de parcours sont relancés. Les chiffres exacts sont consignés après lecture des logs CI, pas inférés. Pas de navigateur/téléphone, émulateur, Firebase réel ou simultanéité réelle dans ce lot.

Sources primaires consultées le 3 octobre 2026 : Firebase transactions https://firebase.google.com/docs/firestore/manage-data/transactions (lecture avant écriture et callback répété) ; Firestore triggers https://firebase.google.com/docs/functions/firestore-events (livraison répétée/désordonnée). Ces références décrivent Firebase, pas une validation du moteur. Les règles et le calcul métier viennent des lots 01/02 et des décisions validées du projet.

Aucun déploiement, fusion dans main, donnée réelle modifiée, migration, QR créé ni opération Firebase. Arrêt après 09a. Prochaine passe bornée : 09b, un autre chemin de gain personnel via le helper existant, en conservant les contraintes de sa mission et la même logique de reçu ; décider le périmètre après lecture du point de reprise. Ne pas refaire 01–09a ni enchaîner tous les gains. Maintenir les sujets ouverts (droits inter-agences, double activation M11, cas isolés, paires annulées, indices finaux et recette globale).


## Lot 09b — deuxième gain au prorata : Numbers Station / M06

Périmètre EXPLICIT_V1 uniquement, avec ou sans QR sécurisés. M03 reste inchangée. M06 passe par un module dédié raccordé au vrai submitMissionAnswer et au helper completePersonalMission, sans nouvelle API callable. Une utilisation interne du helper ne peut plus accorder M06 sans contexte propriétaire, visite enregistrée et réponse correcte. Les autres missions et les sessions historiques conservent leurs traitements.

L’UID, la participation ACTIVE, runtime/session RUNNING, mission personnelle active, lastLocation enregistré par le scan, réponse attendue et registre de la même agence sont relus dans la transaction. L’état de visite vient de la fiche serveur, pas du lastLocation fourni dans la demande. Un contrôle OPAQUE_V1 reste du ressort du scan validé précédemment ; ce lot ne fusionne pas rétroactivement les transactions scan/réponse. La mission M06 de référence n’a pas de chrono propre ; cette passe n’en invente pas.

Bonne réponse : montant personnel brut inchangé ; contribution agence = brut / ACTIVE de l’agence × 10, sans arrondi stocké. Fiche réussie, renseignements acquis (I101 si configuré), scores personnel/agence, reçu personalAwards/M06-joueur et événement PRORATA_M06__joueur sont écrits ensemble. Les bonus collectifs et les autres champs de score sont conservés. Le renseignement existant de même identifiant et même valeur reste inchangé, sans doublon ; un contenu contradictoire provoque un refus sans perte d’indice ni paiement partiel.

Réponse incorrecte : état de visite et mission conservés, tentative incrémentée avec un événement sans réponse attendue ni saisie brute ; pas de score, de reçu de gain ou de renseignement ajouté. La saisie reste dans lastInput de la fiche privée comme précédemment. Une répétition HTTP d’une mauvaise réponse peut compter une nouvelle tentative ; le reçu anti-double versement concerne la réussite, pas la déduplication de toutes les tentatives.

Réponse attendue : valeur de configuration comme précédemment ; si adaptiveIntel n’est pas false et qu’un objectif privé M06 existe, celui-ci est relu dans la transaction. Aucun objectif privé n’est créé/modifié ici. Une valeur privée présente mais corrompue échoue fermée au lieu d’utiliser une réponse de repli. La transmission visuelle historique et la récompense configurée ne sont pas recalculées pour des variantes privées : la cohérence éditoriale d’une variante doit être testée séparément.

Le reçu conserve politique, montant brut/personnel/agence, effectif, révisions, totaux avant/après et copie de la récompense configurée au gain. Retry du propriétaire actif : résultat historique sans nouveau calcul, montant ni indice, même après changement de configuration/effectif. M06 artificiellement réactivée malgré un reçu : refus ; anciens gains sans reçu : aucune migration ou information réinjectée. Les états bruts FAILED/ABANDONED/DISABLED sont contrôlés avant la normalisation partagée pour éviter une fausse ancienne réussite.

La demande d’ouverture du prochain chrono reste après commit. Une erreur est rendue explicitement par nextMissionPending, sans nier les points et le renseignement déjà enregistrés. Pas de file durable de rattrapage créée. Les messages du résultat M06 affichent points personnels et contribution arrondie à deux décimales sans changer les valeurs conservées. Aucun fichier public/ modifié : l’écran existant utilise ces opérations serveur.

Tests des vrais scanLocation, submitMissionAnswer et completePersonalMission, y compris scan avec preuve générée et registre QR simulé, réponse incorrecte avant réussite, I101 conservé et présent une seule fois, effectif variable, reçu réutilisé, rollback et callback rejoué. Le test antérieur garantissant un autre gain non pondéré utilise désormais M04, puisque M06 est précisément intégré dans cette passe ; les tests M03 ne sont pas retirés. Chiffres réels de CI consignés dans la PR après exécution. Firebase/callbacks sont simulés, pas d’émulateur ou de concurrence Firebase réelle, navigateur ou téléphone.

Attention : seules M03 et M06 sont maintenant pondérées. Le classement demeure temporairement mixte et ne doit pas servir d’équilibre final pour un événement. Les autres missions, transferts Infiltration, droits inter-agences, M11 concurrente, cas isolés et indices finaux restent ouverts. Pas de factorisation du code M03 ou de refonte globale des récompenses dans ce lot ; une extraction des contrôles communs pourra être revue après validation des contraintes des missions.

Références primaires vérifiées le 4 octobre 2026 : Firebase transactions https://firebase.google.com/docs/firestore/manage-data/transactions et callable https://firebase.google.com/docs/functions/callable. Les transactions exigent les lectures avant écritures et peuvent rejouer leur callback ; les tests de replay injecté ne prouvent pas la concurrence réelle du service. La configuration de récompense est capturée pour l’appel, pas verrouillée dans son document maître pendant toute la requête.

Aucun déploiement, appel Firebase réel, migration, QR/donnée réelle modifiée, changement de règles ou fusion dans main. Arrêt après 09b. Prochaine passe bornée : 09c, Eyes Only / M04 si le prochain audit confirme le chemin, avec son télégramme et ses étapes conservés. Ne pas recommencer 01–09b ni enchaîner toutes les récompenses.


## Lot 09d — Safe Route / M05, après exception M04

La progression M05 en EXPLICIT_V1 et son dernier gain passent par safe-route-award.js. L’ordre de la route configurée est conservé ; les étapes déjà enregistrées ne sont pas réinitialisées. Chaque scan relit la session RUNNING, le propriétaire, la participation et l’indice actuel de progression avant de décider du point attendu. Un mauvais ordre, un ancien point ou un lieu hors route ne modifient rien dans ce traitement ; le journal générique de scan du moteur reste distinct.

Les étapes intermédiaires enregistrent uniquement la fiche et un événement SAFE_ROUTE_STEP. Le dernier relais valide la mission, le score personnel brut, la contribution agence pondérée, le reçu personalAwards/M05-joueur et l’événement PRORATA_M05__joueur dans une même transaction. L’effectif ACTIVE est celui de l’agence relu lors du gain, pas le quota préparé ni les UID/caches/paramètres du client. Formule du calculateur inchangée : brut / participants actifs × 10 ; pas d’arrondi stocké. Les bonus collectifs, indices, autres agences et chronos présents restent conservés.

Le reçu garde montant brut/personnel/agence, effectif, règle/version, révisions, totaux avant/après et copie de la route utilisée à la réussite. Une nouvelle invocation trouve le reçu sans nouveau paiement ni recalcul après départ/configuration modifiée. Une mission remise à ACTIVE malgré un reçu échoue fermée. Ancienne réussite sans reçu : aucun gain réinjecté ou migration. Le helper générique ne peut pas fabriquer les derniers relais via un progressIndex/lastLocation fourni : en M05 explicite il relit uniquement une réussite déjà enregistrée ; l’attribution initiale exige le traitement de scan.

Résultat de mission : points personnels et contribution agence distingués ; nombre de relais issu de la configuration/résultat au lieu d’un 3 en dur dans l’écran de scan. Le prochain chrono habituel est demandé après commit ; nextMissionPending distingue une erreur de ce suivi d’un gain déjà enregistré. Pas de nouvelle tâche durable. Les QR et leur preuve restent vérifiés par le routage existant avant le traitement ; la preuve QR et les effets de mission ne sont pas une transaction unique.

Compatibilité : anciennes sessions sans participationMode conservent le traitement ordonné et non pondéré. M04 demeure sans prorata par décision explicite, confirmée par test du montant brut. Ses postes, son télégramme et ses étapes ne sont pas modifiés. M03/M06/scoring/participation ne sont pas réécrits. Seules M03/M05/M06 sont pondérées à ce stade ; les autres gains et transferts restent à raccorder. Le classement global n’est pas encore final et M04 est désormais une exception voulue, pas un oubli.

Limites précises : la route de configuration est capturée par appel, mais non verrouillée entre plusieurs scans. Les anciennes progressions sans journal sont acceptées comme état serveur existant, sans fabrication de preuves historiques. Un parcours comportant deux étapes consécutives identiques ne distingue pas, sans identifiant de requête supplémentaire, un nouveau scan physique d’une répétition réseau ; la protection du reçu concerne toujours le paiement final. Les recettes existantes supposent la route normale à relais distincts. Les callbacks relancés dans les tests simulent des conflits contrôlés, pas une concurrence Firestore réelle.

Vérifications : vrais scanLocation, processSequenceScan, helper générique et module, sous doublures Firestore. Scans sécurisés, ordre erroné, répétitions, effectifs, configuration changée, reçu conservé, étapes atomiques, rollback et retry injectés. Les suites des lots précédents sont relancées sans les retirer ; chiffres exacts consignés dans la PR après lecture des logs. Aucune validation sur téléphone, émulateur ou caméra physique dans cette passe.

Références techniques consultées le 4 octobre 2026 : documentation Firebase Transactions and batched writes https://firebase.google.com/docs/firestore/manage-data/transactions ; Call functions from your app https://firebase.google.com/docs/functions/callable. Les lectures transactionnelles précèdent les écritures, et le callback peut être réexécuté. Ces garanties documentées ne constituent pas une preuve de recette de l’application.

Aucun déploiement, fusion dans main, migration, session réelle créée ni donnée réelle modifiée. La passe est limitée à M05. Prochaine phase : M13 / Course Express avec son chrono et sa déduplication, puis autres gains et transferts avant recette d’intégration. Ne pas réintroduire le prorata M04. Maintenir les sujets ouverts : permissions inter-agences, double activation M11, M01 isolé, paires annulées, indices finaux, affichage global et validation émulateur/appareils.


## Lot 09e — Course Express / M13, scans chronométrés au prorata

M13 en EXPLICIT_V1 passe par course-express-award.js depuis le vrai processQrRaceScan. Le helper générique ne peut plus terminer une course active avec une liste de scans fournie ; il peut uniquement récupérer un résultat antérieur. M03/M05/M06 ne sont pas refactorisées et M04 conserve expressément son montant brut, sans prorata. Les anciens clients/sessions sans participationMode conservent leur chemin de course historique.

Chaque scan relit session RUNNING, référence active, propriétaire du téléphone, participation ACTIVE, mission et liste de lieux déjà visités. Les QR non autorisés et les doublons ne comptent pas ; le mode ordonné optionnel conserve sa contrainte. Liste corrompue ou doublonnée : refus au lieu de la nettoyer implicitement. Le gain personnel reste brut ; seule sa contribution à l’agence utilise brut / participants ACTIVE de la même agence × 10, effectif relu au dernier point.

Compte à rebours : l’origine startedGameElapsedMs et la durée déjà enregistrées sont conservées. Le temps restant utilise le même temps de jeu (temps réel moins les pauses) et une horloge serveur relue à chaque tentative de transaction. L’expiration prime, même si le QR aurait terminé la course ou est un doublon. À la borne exacte zéro, aucun gain ; à une milliseconde avant la fin, une réussite reste possible. Aucun scan en pause et aucun redémarrage d’un chrono existant.

L’activation habituelle du chrono à l’ouverture de M13 est conservée dans le helper existant. Si une mission ACTIVE vide n’a encore aucun départ de chrono, le traitement possède un repli transactionnel qui le démarre une seule fois au premier passage, comme l’ancien processQrRaceScan demandait l’initialisation avant son contrôle. Une progression ou un startedAt sans origine de jeu provoque au contraire un refus, pas un nouveau délai. Les helpers partagés d’activation/expiration ne sont pas globalement réécrits dans cette passe : leurs autres entrées demandent encore une recette de concurrence/permissions dédiée.

Dernier point dans le délai : fiche réussie, score personnel, contribution agence, reçu personalAwards/M13-joueur et événement PRORATA_M13__joueur sont écrits ensemble. Le reçu garde effectif, montants, politique, révisions, totaux, lieux visités et temps restant au gain. Une répétition retrouve le résultat historique, même si durée/points/effectif changent ensuite ; aucun gain rétroactif sur une ancienne réussite sans reçu. Une réactivation incohérente avec reçu échoue fermée.

À expiration détectée par ce nouveau scan, sortie FAILED et événement déterministe sont atomiques ; pas de point ni de QR ajouté à la liste. Le traitement historique d’expiration appelé séparément reste compatible avec la réussite/échec déjà stocké, mais n’a pas été converti au nouveau journal dans toutes ses entrées. Le prochain chrono est demandé après le résultat terminal ; son échec est signalé par nextMissionPending sans nier une attribution ou une expiration déjà enregistrée. Pas de file durable de rattrapage.

Configuration : la durée stockée prévaut sur les changements de durée ultérieurs. Le nombre requis, les lieux autorisés, l’ordre et les points restent ceux de la configuration capturée pour la requête, conformément au traitement de course précédent ; ils ne sont pas figés pour toute la session. Un nombre requis devenu incompatible avec les visites ou le nombre de lieux autorisés est refusé sans transformer des visites historiques en récompense automatique. La preuve QR et le journal générique LOCATION_SCAN sont encore séparés de la transaction de course.

Tests : vrais scanLocation/processQrRaceScan/helper générique et fonctions de temps, avec Firestore simulé. Validation sécurisée, scans distincts, doublons, limites temporelles -1/0/+1 ms, pause/reprise des horodatages, même chrono, durée conservée, gain nul, reçus, effectif variable, rollback et retries injectés après délai/pause/doublon. Les anciens tests restent exécutés. Les données de test sont fictives ; aucune clé/partie réelle n’est lue ou modifiée. Résultats CI exacts dans la PR après lecture des logs, sans présenter les trois TODO comme réussites.

Limites : pas de Firebase réel, émulateur, navigateur, téléphone ou caméra physique. Les conflits sont simulés par replay contrôlé, pas par une campagne de charge réelle. Précision numérique JavaScript conservée, pas de calcul rationnel exact. Les écritures score et journal sont atomiques par gain, pas l’ensemble QR/chronomètre/transition de missions de toute l’application. Les autres gains de contacts/renseignements/transferts restent sur leurs chemins précédents et le classement global demeure mixte.

Références primaires consultées le 4 octobre 2026 : Firebase Transactions and batched writes https://firebase.google.com/docs/firestore/manage-data/transactions (lectures avant écritures, aucune écriture partielle, callback répétable) ; Call functions from your app https://firebase.google.com/docs/functions/callable. Ces contrats du service ne remplacent pas la recette de l’application.

Aucun déploiement, migration, fusion dans main, donnée réelle modifiée ou changement de QR, règles Firestore, fichiers public/ ou configuration Firebase. Arrêt après 09e. Prochaine phase bornée : gains des missions de renseignements M08/M09, à examiner puis scinder si nécessaire, sans réintroduire le prorata M04. Conserver ouverts les gains de contacts, transferts Infiltration, permissions inter-agences, M11 concurrente, cas isolés, paires annulées, indices finaux et recette complète.


## Bloc groupé M08/M09 — validation et gains de renseignements (4 octobre 2026)

Le travail de revue locale est désormais raccordé à submitIntelMission et completePersonalMission dans une même passe pour The Courier et Loose Lips. Le nouveau service commun est limité à EXPLICIT_V1. Les sessions historiques gardent leur chemin antérieur. Eyes Only / M04 reste sans prorata, selon la décision utilisateur ; ses postes et son télégramme ne sont pas modifiés.

La transaction relit la session en cours, le propriétaire, la participation ACTIVE, la mission courante et son objectif privé. Une réponse privée manquante/corrompue ne se transforme plus en réponse générique en mode adaptatif. Le mode expressément non adaptatif sans objectif assigné conserve la réponse configurée. Une mauvaise réponse ne change que la tentative de cette mission et son événement de refus, sans score ni indice ajouté.

Une réussite enregistre ensemble mission, points personnels bruts, contribution agence selon le calculateur existant (brut / ACTIVE de la même agence × 10), reçu personalAwards/M08-joueur ou M09-joueur et événement unique. Les reçus préservent les montants et effectifs observés ; pas de recalcul après un départ, pas de second paiement, pas de migration des anciennes réussites. Aucun renseignement final supplémentaire inventé. Les objectifs, dossiers confidentiels, indices acquis, bonus et détails déjà enregistrés des autres missions sont préservés. Le traitement laisse seulement les statuts de missions encore en attente avancer normalement.

La redistribution des sources reste appelée par le handler. Son échec est signalé par intelAvailabilityPending, sans faire échouer une réponse connue vérifiée dans la transaction. Le prochain chrono reste demandé après réussite et son échec signalé par nextMissionPending, indépendamment du gain. Ces suivis ne sont pas dans la transaction ni une file durable de rattrapage. Une session disparue ou dont le mode a changé pendant la demande ne peut produire un faux succès.

Vérifications groupées : les tests de la revue locale ont été raccordés au vrai chargeur du backend, en remplaçant ses normalisateurs simulés par les fonctions réelles. Deux tests complémentaires couvrent le handler historique et la disparition de session. La suite existante (dont redistribution des sources, M03/M05/M06/M13 et exception M04) est relancée. Les résultats exacts sont inscrits dans la PR après lecture de CI, jamais additionnés aux contrôles locaux antérieurs.

Limites : Firestore et services Firebase simulés, pas de recette sur émulateur/navigateur/téléphone ou de concurrence réelle. Le maître des montants est capturé par appel, non verrouillé pendant toute une partie. Une mauvaise réponse répétée peut compter plusieurs tentatives. La préservation des autres missions dans ce module ne corrige pas globalement tous les usages du normalisateur partagé. Réponses dans la fiche et objectifs privés comme auparavant, jamais dans les reçus/événements publics. Les permissions inter-agences restent un chantier distinct.

M03/M05/M06/M08/M09/M13 sont pondérées après intégration ; M04 reste l’exception voulue. Les gains de contacts M01/M07, bonus collectifs/transferts, cas isolés et indices finaux restent à revoir avant de déclarer un classement final. Prochain bloc fonctionnel : contacts et attribution des gains, sans reprendre les missions déjà raccordées. Aucun déploiement, migration, activation de mode, fusion main, QR ou donnée réelle modifié dans cette passe.

Références techniques consultées le 4 octobre 2026 : Firebase, Transactions and batched writes (https://firebase.google.com/docs/firestore/manage-data/transactions), et Call functions from your app (https://firebase.google.com/docs/functions/callable). Ces contrats API ne remplacent pas la recette de Spy Party.


## Bloc contacts M01/M07 — confirmations, gains et départs (5 octobre 2026)

Les trois handlers existants (submitFamilyContact, requestForeignContact, confirmForeignContact) utilisent un service partagé en EXPLICIT_V1. Family Reunion garde la saisie réciproque des deux matricules ; Foreign Contact garde sa demande puis la confirmation du destinataire dans les alertes. Le serveur relit la session RUNNING, les deux participations, le propriétaire du terminal, les agences/objectif et la demande avant les écritures. Aucun nouveau QR, formulaire ou mode de jeu.

La confirmation et tous les gains éligibles sont dans la même transaction. M01 peut terminer les deux fiches : leurs contributions sont additionnées dans le même score sans écrasement. M07 ne récompense que les joueurs dont M07 est active et dont l’agence demandée correspond à l’autre agent ; le destinataire peut aider sans gagner de points s’il réalise une autre mission ou cherche une autre agence. Une rencontre déjà confirmée peut servir à sa propre M07 devenue éligible ensuite, mais chaque fiche/mission ne reçoit qu’un gain.

Chaque réussite garde les points personnels bruts et une contribution calculée par le module existant : brut / participants ACTIVE de l’agence × 10. Un reçu personalAwards/M01-joueur ou M07-joueur et un événement PRORATA_Mxx__joueur sont enregistrés avec le contact, les scores et la notification. Les dénominateurs des deux agences d’un contact M07 sont distincts. Aucun bonus Full Cell n’est recalculé par ce bloc. Les contacts, indices et anciens détails d’autres missions restent conservés, notamment les durées enregistrées ; une notification confirmée conserve son état lu/non lu.

Le rapprochement après départ utilise le même planificateur de gain M01 : un objectif abaissé déjà atteint par de vrais contacts peut se terminer au prorata, sans nouvelle rencontre inventée. Un joueur seul sans contact validé reste en attente ; la limite abaissée ne remonte pas au retour d’un collègue. Les demandes PENDING annulées par départ ne sont pas réactivées silencieusement ; les contacts CONFIRMED et anciens reçus restent inchangés. Le retour d’une paire annulée nécessite toujours une reprise explicite à concevoir, pas un second clic de confirmation ancien.

Le helper générique M01/M07 ne peut plus fabriquer un gain depuis une liste/code fourni en mode explicite. Les anciennes réussites, y compris reçus M01 de l’ancien format, ne sont pas migrées ; une mission réactivée malgré un reçu ne peut recevoir un second gain. Le suivi Full Cell et prochain chrono est postérieur au commit : échecs signalés séparément, pas de gain annoncé échoué alors qu’il est enregistré. Ces suivis ne sont pas une file durable.

Tests groupés utilisant les vrais handlers et les réconciliations du dépôt avec Firebase simulé : réciprocité, deux récompenses, objectifs M07 asymétriques, départ/retour, doublons, reprise, rollback, callback rejoué et état lu des notifications. Les deux anciennes assertions de score agence M01 dans les tests de départ changent selon la formule (400 plutôt que 40 ou 80) ; leurs assertions de points personnels/contacts sont conservées. Les résultats exacts de la suite existante sont consignés dans la PR après exécution, sans les inventer depuis le nombre de fichiers.

Limites : aucune recette sur émulateur, téléphone ou concurrence Firebase réelle. Le roster complet est relu pour chaque contact (maximum 120 fiches), avec coût/contention à mesurer ; ce choix privilégie la cohérence d’effectif, pas une optimisation de charge prouvée. Les règles de participation et les autres maîtres sont inchangés. Les fonctions de disponibilité peuvent agir séparément avant une demande ; leurs erreurs sont signalées. Les paramètres de points sont côté serveur, pas figés par session. Aucun rééquilibrage rétroactif.

M01/M03/M05/M06/M07/M08/M09/M13 sont maintenant raccordées au prorata dans le mode expérimental. **M04 demeure sans prorata à la demande utilisateur.** Infiltration (gains/vols), cohérence des bonus collectifs et affichages, permissions inter-agences, concurrence M11, indices finaux et recette intégrée restent à examiner. Ne pas déclarer l’application finale sur la seule réussite des tests simulés.

Référence technique consultée le 5 octobre 2026 : Firebase, Transactions and batched writes — https://firebase.google.com/docs/firestore/manage-data/transactions ; cette documentation explique les lectures avant écritures et le rejeu du callback, sans prouver une recette de Spy Party. Aucun déploiement, migration, modification de QR/règles/maîtres/configuration Firebase ni fusion main. Prochain bloc : Infiltration et cohérence des totaux, puis contrôle transversal des parcours ; ne pas refaire les missions déjà raccordées.

Contrôle de non-régression du bloc contacts : la première exécution a détecté que la mise à jour préalable des disponibilités M01 recopiait les états normalisés de toutes les missions, remplaçant une durée M13 déjà stockée (5 par 60 après modification de configuration). La mise à jour de disponibilité est désormais limitée à M01 ; les autres états bruts restent inchangés. Le test qui a détecté ce cas est conservé. Cette correction locale ne refond pas tous les usages du normalisateur partagé.


## Bloc Infiltration / M14 et cohérence des totaux — 5 octobre 2026

La voie EXPLICIT_V1 de submitInfiltration passe par infiltration-award.js. Le QR de carte cible demeure opaque et sensible à la casse ; le master de cartes est lu dans la transaction, avec refus si plusieurs identités portent la même clé. La session, le propriétaire, les deux participations et leurs agences sont relus. La cible n’a pas besoin d’un UID connecté si elle est explicitement ACTIVE. Pas de nouvelle carte, clé, identité ou notification de règle inventée. La voie historique reste conservée pour les anciennes sessions.

Gain de mission : points personnels bruts et contribution agence au prorata de l’effectif ACTIVE de l’agence source. Vol : montant configuré pointsAgency plafonné au score disponible de la cible, puis transféré tel quel. Aucun coefficient sur le vol et aucun prélèvement sur la fiche individuelle de la cible. Les deux agences perdent/gagnent exactement le même transfert ; seule la récompense de mission ajoute de nouveaux points agence.

Score d’agence : score = personalPoints + agencyBonus. personalPoints signifie contributions des missions personnelles, pas somme brute des fiches. agencyBonus conserve ici le modèle existant : bonus collectifs plus solde net des transferts. Il peut donc être négatif sans que le total soit négatif. score-totals.js vérifie types, valeurs bornées et cohérence avec une tolérance numérique flottante ; aucune donnée manquante n’est remplacée par zéro et aucun historique n’est recalculé. Incohérence : transaction refusée, diagnostic organisateur disponible.

Une transaction enregistre mission réussie, fiche/indice de l’attaquant, deux totaux d’agence, reçu personalAwards/M14-joueur, premier marqueur de compromission et événement INFILTRATION_SUCCESS déterministe. Le reçu conserve effectif, montants, soldes avant/après et renseignement attribué. Les dossiers/points personnels de la cible, autres agences, contacts et détails de chrono des autres missions ne sont pas modifiés. Le même renseignement existant est conservé ; contenu contradictoire ou protocole totalement absent = refus plutôt qu’un indice fictif.

La règle uniqueTargetPerAgency est conservée : une même cible ne peut être exploitée par deux membres de la même agence si elle est activée. Désactivée explicitement, plusieurs membres peuvent chacun réussir leur M14 ; chaque gain possède son propre reçu et le premier marqueur reste intact. Une demande identique déjà réussie retrouve son résultat, sans nouveau vol ni renseignement, même si la cible quitte ensuite la partie. Une autre cible ne remplace pas le reçu. Le helper générique ne crée jamais une nouvelle infiltration à partir d’un patch reçu.

Le nouvel événement est écrit avec les scores, sans valeur de protocole/QR dans son contenu. Il conserve le type et les champs attendus du routeur de notifications existant ; cette passe ne modifie pas la diffusion de ses alertes. Le démarrage du prochain chrono reste un suivi après commit : avertissement distinct en cas d’échec, pas de second transfert au retry. Les valeurs de configuration sont capturées pour un appel, non verrouillées sur toute la partie.

Rubrique organisateur « Contrôle des totaux d’agence » : lecture à la demande de getAgencyScoreBreakdown, réservée au rôle organisateur. Présente les quatre agences, leur total, contributions personnelles, bonus/transferts nets et écarts. Aucun bouton de réparation, pas de lecture continue, aucun secret de joueur transmis. Instantané transactionnel ; un changement de partie/compte invalide la réponse affichée. Ce contrôle est ARITHMÉTIQUE, pas un audit de légitimité de tous les gains ni une reconstruction exhaustive des reçus.

Tests groupés des vrais handlers Infiltration et diagnostic, calcul pur et interface du panneau : transferts plafonnés/fractionnaires/nuls, cible sans terminal, unicité, retours réseau, QR sensible à la casse/ambigu, conservation d’indices et de chrono, scores contradictoires, rollback et callbacks rejoués après changement de solde/effectif/pause. Les tests du bloc contacts et des missions précédentes restent exécutés. Résultats réels dans la PR après lecture de CI. Firebase, événements concurrents et DOM sont simulés : aucun téléphone, navigateur physique, émulateur ou test de charge réel.

Références primaires consultées le 5 octobre 2026 : Firebase Transactions and batched writes https://firebase.google.com/docs/firestore/manage-data/transactions ; Cloud Firestore triggers https://firebase.google.com/docs/functions/firestore-events. Lectures avant écritures et callback transactionnel répétable ; les événements peuvent être redélivrés. Ces contrats ne constituent pas la recette de l’application. Le journal à identifiant déterministe évite de recréer le même événement lors d’un retry applicatif.

Aucun déploiement, migration, appel Firebase réel, donnée réelle modifiée, règle Firestore élargie ou fusion dans main. **M04 reste sans prorata.** Toutes les autres missions personnelles existantes ont maintenant leur gain raccordé, mais l’application entière n’est pas finalisée : bonus collectifs et chaîne M11, permissions inter-agences, reprise des paires annulées, cas M01 isolé, indices finaux et recette transversale restent à vérifier. Les anciennes sessions ne sont pas converties.

Prochain bloc : contrôle transversal des parcours et de la chaîne collective, avec revue des droits et des points de reprise réellement ouverts ; ne pas repartir sur une série de réécritures de chaque mission. Conserver les reçus existants et l’exception M04. Une incohérence signalée dans les totaux ne donne pas l’autorisation de réparer des scores réels automatiquement.


## Nouvelles règles — demande du 5 octobre 2026, livraison par phases

Priorité donnée par l’utilisateur avant la finalisation transversale : (1) Course Express doit désigner deux points précis attribués aléatoirement ; (2) rubrique Info collectée pour encoder des phrases secrètes adverses avec tolérance et leur faire perdre des points ; (3) remplacer Checkmate par une lettre remise à chaque agent en fin de missions personnelles, permettant à l’agence de reconstituer le mot de passe et sa récompense finale. Ces nouvelles règles remplacent les travaux prévus sur l’ancien final ; M04 reste sans prorata.

**Phase 1 livrée dans le code : Course Express à deux destinations.** Le formulaire des nouvelles sessions EXPLICIT/SECURE transmet courseExpressMode=ASSIGNED_PAIR_V1. Le serveur fige le catalogue nommé admissible à la création et le revérifie avant publication. Le mode historique et les requêtes anciennes sans champ restent inchangés : aucune migration d’une course en cours. La capacité/identité de requête et les protections contre double création sont conservées ; le nouveau mode fait partie de l’empreinte seulement lorsqu’il est demandé, sans casser les anciens reçus.

Quand M13 devient active dans une session RUNNING, le serveur tire deux lieux distincts parmi les lieux admissibles encore actifs. Le tirage et le départ du chrono sont stockés ensemble dans la fiche. Les deux destinations restent identiques après rechargement, récupération de carte ou réintégration autorisée ; pas de nouveau tirage pour améliorer sa course. Un retardataire aura son propre tirage à l’activation. Les joueurs peuvent partager la même paire par hasard : aucune exclusivité ou répartition parfaite n’est promise.

Interface : les deux noms exacts et leurs identifiants sont affichés, chacun avec son état à rejoindre/validé. Ordre libre pour cette nouvelle règle (distinct de Safe Route). Le rappel de scan nomme les destinations restantes. Tous les autres QR sont refusés pour M13 même s’ils existent dans le parc. Sans paire valide, l’interface n’offre pas un scan au hasard et le serveur refuse ; moins de deux lieux disponibles bloque l’activation sans lancer son chrono. Ni les noms des lieux ni les QR physiques ne sont modifiés.

Prorata, compte à rebours, pauses, protection QR et reçu du gain M13 sont conservés. Le nouveau mode impose exactement deux scans admissibles, indépendamment des anciens paramètres requiredScans/ordered/allowedLocations après création. Le reçu garde une copie des deux destinations. Le normalisateur conserve les champs de durée/paire du nouveau mode, et les autres missions restent inchangées. Le catalogue de session n’est pas un secret ; les tokens de QR n’y figurent pas.

Limites : activation au moment où le serveur constate M13 active via le helper existant, pas nécessairement à l’instant où le téléphone affiche l’écran. Une destination retirée du terrain/désactivée après attribution ne fait pas tirer une remplaçante automatiquement ; intervention organisateur nécessaire, plutôt que modifier la règle ou redonner du temps. Hors pool nommé de session, aucun tirage improvisé. Les tests rejouent des callbacks mais ne prouvent pas une concurrence réelle Firebase. Écriture et lecture UI testées sous doubles ; pas de téléphone, émulateur ou installation Firebase réelle dans cette passe.

**Phase 2 à développer ensuite : Info collectée.** Comparaison serveur des phrases adverses (accents/casse/ponctuation et tolérance paramétrable), pénalité d’agence sans transfert implicite, sans répétitions exploitables. Montant, seuil, nombre d’essais et granularité des phrases à confirmer. Fermer la lecture directe des protocoles adverses avant tout usage réel de la pénalité ; ne jamais envoyer les réponses secrètes dans une liste de validation client. Ce bloc n’est pas codé par la phase 1.

**Phase 3 à développer : Checkmate collectif à lettres.** Pas de nouveau final actif dans cette passe. Prévoir longueur du mot de passe, attribution des lettres aux effectifs variables, fin réussie vs abandon des missions, arrivées/départs, validation unique et récompense finale. Le mot complet et les lettres non gagnées doivent rester privés jusqu’aux conditions voulues. Le schéma fixe à quatre indices du Checkmate historique ne doit pas être réintroduit comme solution finale.

Références API vérifiées le 5 octobre 2026 : Node.js crypto.randomInt (tirage uniforme sans remise via deux index), https://nodejs.org/api/crypto.html ; Firebase transactions, https://firebase.google.com/docs/firestore/manage-data/transactions (lectures avant écritures, callback rejouable, publication atomique). Références de service, pas preuves de recette sur appareils.

Aucun déploiement, fusion dans main, migration, création de partie réelle, règle Firestore, données maîtres ou QR réels modifiés. Point de reprise : terminer cette phase 1 avec les contrôles ciblés et la régression globale, puis seulement phase 2. Résultats réellement lus à consigner dans la PR. Ne pas relancer les précédents micro-lots ou le prorata M04.
