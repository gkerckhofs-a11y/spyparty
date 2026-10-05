# Évolutions de missions — 5 octobre 2026

Demande utilisateur prioritaire : travailler par phases sur Info collectée, Course Express et le remplacement de Checkmate. Ces changements passent avant la recette de l'ancien final. M04 demeure sans prorata.

## Phase 1 — Info collectée (raccordée dans cette branche, non déployée)

Le joueur trouve dans ses renseignements un champ de phrase complète et un choix d'agence adverse. La phrase d'approche et la phrase de réponse sont comparées séparément aux protocoles copiés dans les fiches de la session ; le geste n'est pas une phrase. Une réussite retire des points à l'agence visée, sans gain pour le déclarant ni transfert vers sa propre agence.

Le montant de pénalité, la tolérance et le délai individuel ne sont PAS déduits de la demande utilisateur : l'organisateur doit les renseigner explicitement dans le nouveau panneau, avant le top départ. Aucun montant n'est prérempli/activé. Option réservée à une session EXPLICIT_V1 READY, non commencée ; la partie historique n'est pas modifiée. Les snapshots privés sont fixés lors de cette préparation et la modification est refusée dès RUNNING, même après une pause.

Choix de fonctionnement implémentés pour cette version, à modifier si l'organisateur souhaite une autre règle : chaque phrase est pénalisable une fois par agence adverse qui la découvre, pas une fois par joueur ; approche et réponse indépendantes. Un solde nul consomme la découverte sans retrait futur différé. La pénalité est plafonnée au solde disponible, sans prorata et sans retrait aux fiches personnelles. Un délai individuel réglable (5–300 s) et un délai d'agence de 2 s limitent les essais ; pas d'indicateur de proximité ni d'affichage de la bonne phrase en cas d'échec.

Tolérance orthographique, pas sémantique : normalisation casse/accents/ponctuation/espaces puis distance de caractères. Seuil de 0–15 % choisi par l'organisateur, au maximum 3 éditions. En dessous de 20 caractères normalisés : correspondance exacte. Les chiffres ne peuvent changer. Une phrase tronquée, trop différente, commune à plusieurs références ou attribuée à la mauvaise agence n'est pas validée. Le système ne prétend pas comprendre des paraphrases.

Transmission et pénalité enregistrées dans une transaction avec reçu de requête, découverte unique, score et notifications. Réponse perdue : même identifiant et même contenu peuvent être renvoyés sans nouveau retrait. Départ, pause ou clôture interdisent les nouveaux essais. Un protocole ciblé changé en cours de session provoque un refus avant retrait, pas un changement silencieux de référence. Les notifications à la cible n'indiquent ni la phrase ni l'identité du déclarant.

Protection de confidentialité nécessaire pour ne pas lire directement les réponses : agencies est désormais réservé à l'organisateur dans firestore.rules ; le joueur continue à lire son propre recognitionProtocol dans sa fiche. Le frontend actuel n'effectue aucune lecture directe de la collection agencies (contrôle statique ajouté). Les autres règles inter-agences attendent toujours leur audit. L'évaluation sur émulateur n'a pas été exécutée dans cette phase : les règles et le code devront être livrés/testés ensemble avant une activation réelle. Les documents admin, claims, requests et throttles restent sous le refus client par défaut. Les références normalisées restent privées ; aucun texte saisi/attendu dans événements, reçus publics ou notifications.

Diagnostic : score = personalPoints + agencyBonus reste vrai. agencyBonus contient désormais aussi ces pénalités, sans leur inventer une provenance de bonus collectif. Le panneau de diagnostic le précise. Les points de M01–M15 existants ne sont pas recalculés.

## Phase 2 — Course Express à deux lieux attribués (à faire)

Remplacer la collecte de deux QR quelconques par exactement deux lieux distincts choisis aléatoirement côté serveur et attribués au joueur. Noms précis affichés au terminal (exemple demandé : Valise diplomatique). La paire reste stable après un rechargement ou un nouveau scan : pas de nouveau tirage pour contourner une destination. Préserver chrono/pause, QR protégés, doublons, reçu et formule de points déjà intégrés. L'utilisateur n'a pas imposé un ordre entre les deux lieux : ne pas créer cette contrainte sans le signaler. Anciennes parties inchangées. Ne pas annoncer cette phase livrée depuis le travail sur Info collectée.

## Phase 3 — Nouveau Checkmate par lettres (à concevoir puis coder)

Remplacer le questionnaire actuel par un mot de passe collectif : une lettre remise à chaque joueur ayant terminé son parcours, puis recomposition et validation par l'agence, avec récompense finale unique. Ne pas ajouter ces lettres à l'ancien final comme une épreuve supplémentaire. Conserver la séparation missions personnelles/final et l'exception M04.

Décisions à régler à cette phase avec l'organisateur : une mission échouée ou abandonnée compte-t-elle comme terminée pour obtenir la lettre ? Comment choisir un mot/mot de passe de longueur compatible avec un effectif variable ? Quelle règle de récupération des lettres lorsqu'un membre quitte la partie, et d'intégration d'un retardataire ? Ne pas faire de lettre indispensable accessible uniquement à un absent. Il faut fixer cette mécanique avant d'implémenter et avant de réécrire la chaîne M11→M12 ou les anciens indices finaux.

## Vérifications et livraison

Tests groupés des vrais handlers, de la correspondance et de l'interface avec doubles Firestore/DOM, suivis de la suite existante. Résultats réellement lus consignés dans la PR, pas présumés depuis le nombre de fichiers. Pas de téléphone/caméra/Firestore réel dans cette phase, pas de déploiement, migration, activation de partie ni fusion dans main.

Références techniques vérifiées le 5 octobre 2026 : Firebase transactions https://firebase.google.com/docs/firestore/manage-data/transactions ; confidentialité par document https://firebase.google.com/docs/firestore/security/rules-fields. Les règles lisent des documents complets : les références privées ne doivent pas être dans un document public. Les transactions relisent avant écriture et peuvent réexécuter le callback ; les tests injectés ne reproduisent pas toute la concurrence réelle.
