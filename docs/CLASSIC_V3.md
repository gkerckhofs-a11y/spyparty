# Spy Party Classic — patch V3 RC1

État du 8 décembre 2026. Version `classic-3.0.0-rc.1`. Base :
`release/spy-party-v2`, commit `92740e406d86e82b19883790672a665d223544b9`.
Ce document décrit une version candidate, pas une certification terrain.

## Utilisation

Dans PRÉPARER, choisir une nouvelle session à participation explicite, puis le
format Classic V3 ou Grand groupe 120. Le mode historique reste disponible.
Les nouvelles règles ne migrent pas les anciennes sessions. V3 conserve la
finale à quatre preuves, incompatible avec la variante Checkmate par lettres.
Les dix postes doivent être nommés et actifs. Tous les joueurs prévus doivent
avoir activé leur carte avant le lancement. Le nombre prévu est la capacité V3.
Les effectifs de classement sont figés au lancement. Les admissions nouvelles
après lancement sont refusées ; leur arbitrage spécifique reste à développer.
La récupération d'un terminal existant utilise le parcours de régie dédié.

Formats 90/120/150 minutes ; quorum Rendezvous 80 % ou 100 % ; Flash classique
ou cellules ; missions personnelles facultatives M03/M13/M07/M14/M05.
Les preuves M04/M06/M08/M09 restent obligatoires pour la finale.
Le format 120 minutes et les cellules restent expérimentaux, sans pilote humain.
La durée globale est un objectif d'animation ; l'organisateur clôture la partie.

## Moteur et données

Le manifeste privé `admin/scenarioV3` fige les règles et le roster éligible.
Le document session ne publie que les métadonnées de missions et les effectifs
numériques par agence, jamais les identifiants de joueurs, réponses ou codes.
Les callables et triggers utilisent un contexte asynchrone par requête pour
éviter qu'une configuration de session ne contamine une autre session.
Les scans V3 demandent missionId et operationId. Un reçu privé mémorise le
résultat ; un rejeu ne verse aucun point supplémentaire. Une opération restée
PROCESSING après interruption nécessite un diagnostic, pas un renvoi aveugle.

| Mission | Transitions principales |
| --- | --- |
| Personnelle | LOCKED → ACTIVE → COMPLETE ; échéance selon mission |
| M10 | LOCKED → READY → ACTIVE → COMPLETE ou FAILED |
| M15 | LOCKED → AVAILABLE → ACTIVE → COMPLETE ou FAILED ; retry motivé par régie |
| M11 | LOCKED → PREPARING → READY → ACTIVE → COMPLETE ou FAILED |
| M12 | LOCKED → ACTIVE → COMPLETE ; ouverture de secours motivée sans bonus |

Une expiration Flash conserve les cellules déjà récompensées et ouvre la finale.
Une cellule achevée rapporte 25 points ; à 17 joueurs : 4/4/4/5, à 18 : 4/4/5/5.
Le mode classique conserve son bonus global. Les codes privés ne sont pas redistribués
lors d'une deuxième préparation. M13 démarre au premier scan valide.
Les chronomètres soustraient les pauses. M12 ne ferme pas les missions personnelles.

V3 crédite les gains personnels bruts. Le classement calcule P × Nref/N + C + T,
avec N figé au lancement, Nref minimum positif, bonus collectifs et transferts
non pondérés. Les reçus d'infiltration permettent de séparer T du cumul historique
agencyBonus sans le recompter. Les ex aequo sont conservés. Les anciennes règles
de prorata restent applicables aux sessions historiques.

## Couverture du cahier des charges

« Implémenté » désigne du code et des tests locaux, pas une validation physique.

| Exigences | État RC1 |
| --- | --- |
| 001 Versions / inventaire | Version client/serveur visible ; règles déclarées, pas hash runtime. Inventaire exact de toutes les fonctions initiales et rollback effectif à vérifier au déploiement. |
| 002 Flash | Préparation transactionnelle, roster figé, READY, codes privés, lancement volontaire implémentés. |
| 003–004 Scans | Contexte explicite, voie QR unique, choix externe et reçu idempotent implémentés. |
| 005 Manifeste | Règles figées par session, métadonnées publiques expurgées ; revue exhaustive des textes terrain à poursuivre. |
| 006 États | Transitions protégées, reçus personnels/collectifs et reprise de chaîne ; interruption d'opération à diagnostiquer en régie. |
| 007 Indices | Désambiguïsation, dont SIBIR/SOKOL, testée. |
| 008 Formats | Formats, quorum, choix de missions et cellules ; presets non validés humainement. |
| 009–013 Missions collectives et sûreté | Départ volontaire, retry M15, cellules Flash, consignes M14, secours M12. |
| 014 Parcours | Missions personnelles conservées et lancement collectif distinct ; compréhension sans aide à tester humainement. |
| 015 Dossier | Télégramme et code reçu Flash conservés dans le dossier du propriétaire. |
| 016 Contacts | Demandes prioritaires, refus par destinataire, notification ; tutoriel en support terrain, pas assistant interactif complet. |
| 017–018 Scanner / temps | Circuit commun, corrélation, statut activation distinct, heartbeat et correction d'horloge ; caméra physique à tester. |
| 019 Accessibilité | Cibles tactiles, focus et portrait 390 px ; audit contrastes complet et appareils réels non réalisés. |
| 020 Préparer | Quatre panneaux, configuration, cartes/QR existants, contrôles postes et effectif ; checklist exhaustive à compléter. |
| 021 Animer | Tableau brut/ajusté, états, préparation/échec visibles ; alertes fines et filtres supplémentaires restent à compléter. |
| 022 Arbitrer | Départ/récupération existants, prolongation, retry M15, préparation Flash, ouverture finale avec motif ; annulation régie des demandes bloquées non ajoutée. |
| 023 Clôturer | FINISHED, révélation séparée, projection expurgée et rapport JSON. |
| 024 Participation | Roster figé privé, récupération et départs ; admission tardive V3 volontairement fermée en RC1. |
| 025–026 Scores / concurrence | Registres, formule figée, contrôles serveur et charge locale vérifiés. |
| 027 Mesures | Latence et résultat des scans privés, script reproductible ; objectif Wi-Fi/4G et dashboard complet à définir après pilote. |
| 028 Confidentialité | Accès et secrets protégés ; retentionDays=null, aucune purge automatique. Politique de conservation à décider. |
| 029 Qualité | CI unitaires/émulateur/navigateur ; recette physique, isolée en ligne et rollback réel restent distincts. |

## Preuves et limites

- 1 078 tests unitaires/contrats client passent : `node --test tests/*.test.mjs`.
- 16 tests sur l'émulateur Firestore passent, dont règles d'accès et concurrence
  du vrai moteur. 69 propriétaires simulés, 68 scans simultanés : 68 réussites,
  zéro perte/double attribution, états et scores vérifiés ; dernier relevé
  p50 5 262 ms, p95 9 102 ms, total 9 769 ms. Ce n'est pas une mesure production.
- Chromium : quatre espaces régie, choix preset V3, portrait 390 px sans débordement,
  dossier privé et choix mission depuis QR externe passent. Firebase y est simulé.
- Authentification réelle à 69 comptes, caméra, Android/iPhone, Wi-Fi/4G, circulation
  et intérêt du jeu ne sont pas validés par ces tests.
- T04, T11, T13–T15, T18–T20 et T23 ont une preuve automatisée ciblée ; T02 utilise
  des contextes auth simulés, T21 un navigateur à Firebase simulé. T03, T06–T10,
  T12, T16–T17 ont une couverture de régression et des cas V3 partiels. T01/T05
  nécessitent aussi le contrôle de la version publiée et d'un vrai QR. T22/T24
  restent à faire. Ne pas déclarer les 24 scénarios intégralement validés.

## Publication et retour arrière

L'organisateur a explicitement autorisé le 8 décembre le remplacement de l'ancienne
version sur `spy-party-b48ad`, malgré l'absence de projet de staging distinct.
Cette autorisation remplace la condition de staging préalable du document, mais
ne constitue pas un résultat de recette. Ne pas qualifier cette publication de GO terrain.

Publier uniquement Classic après identification du site Hosting et inventaire
Functions. Ne pas supprimer les fonctions étrangères à Classic, les sessions ou
les identités. Conserver l'ancienne release Hosting et la source serveur initiale
avant intervention. Déployer Functions puis le client, avec règles/indexes du
même candidat si nécessaires. Conserver les assets du dépôt complet : ce checkout
local de travail n'est pas à utiliser directement comme dossier Hosting complet.

Retour arrière : restaurer la release Hosting précédente depuis Firebase et
redéployer la source serveur réellement sauvegardée. Une ancienne source ne doit
pas reprendre une session V3 en cours : la mettre en pause d'abord et préserver
ses documents. Aucun effacement/migration de données n'est inclus dans ce patch.
L'historique Git est conservé et la branche principale n'est pas fusionnée automatiquement.

### État observé de la publication

Le 8 décembre 2026, la console Hosting du site `spy-party-b48ad` affiche la release
courante `96ecb7`, datée du 21 novembre 2026 à 11:15 dans la console. Ce hachage
Hosting n'est pas un commit Git. Aucune publication V3 n'a été effectuée : la CLI
locale n'a aucun compte autorisé et le terminal intégré Cloud Shell affiche
« Site Unavailable / Unable to access this site », y compris après rechargement.
La connexion Google à la console ne fournit pas à elle seule une authentification
à la CLI. Les fonctions initiales n'ont donc pas été sauvegardées/inventoriées via
API de déploiement. La source et l'ancienne release doivent être conservées avant
la publication autorisée. Les sessions existantes n'ont pas été modifiées.

### Compatibilité avec les règles Light — 8 décembre 2026

Le ruleset de production communiqué par l'organisateur,
`ebe7bb0d-cf23-40ba-94d8-b012b9edd84b`, contient des règles Light absentes du candidat
initial et autorise la lecture des missions d'agence Classic à tout utilisateur connecté.
Le fichier combiné conserve le bloc Light : info/résultats publics, tableau réservé
à un membre présent avec email vérifié, dans sa propre agence et après revealAt ;
aucune écriture client. Classic applique la restriction d'agence déjà testée.
Le script accepte cet ancien ruleset précisément identifié ou les nouvelles règles
identiques, sauvegarde les règles initiales puis publie les règles combinées après
les fonctions Classic et avant Hosting. Aucune modification des données Firestore.
Quatre tests d'intégration supplémentaires vérifient les accès Light et la séparation
entre les autorisations Classic et Light. Une autre version de règles inattendue
reste bloquante, sans forcer son remplacement.
Validation locale après fusion : 1 078 tests unitaires et 20 tests émulateur réussis,
dont les quatre nouveaux tests Light. Aucun déploiement n'est réalisé par ces tests.
