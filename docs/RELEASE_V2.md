# Spy Party — candidat unifié V2

Point de reprise du 5 octobre 2026. Branche unique de continuation : `release/spy-party-v2`.
La publication Firebase reste manuelle, effectuée par Guilz. Aucun déploiement, appel Firebase réel, modification de partie, migration, seed ou fusion dans `main` pendant cette intégration.

## Ce qui est réellement réuni

La base est PR30, commit `911965cdf19eb994cc4221f00d0d30ec04fe1d7a`, avec les gains de contacts et d'Infiltration des PR27/28. Info collectée provient de PR29, commit `36fa85a5f7222e20384972adbb3a83189560d407`. Checkmate est repris comme module indépendant, pas comme fusion du candidat ancien PR26 : ses anciens calculs de points, pénalités et Course Express ne sont pas importés.

| Évolution | Fonctionnement dans ce candidat |
| --- | --- |
| Course Express / M13 | Deux lieux distincts, nommés, aléatoires et persistants par agent ; attribution au démarrage de sa course avec le chrono ; scans dans un ordre libre ; aucun autre QR ne compte ; aucun nouveau tirage après reconnexion. |
| Informations collectées | Saisie d'une phrase complète et de l'agence adverse ; tolérance bornée ; pénalité sur la cible seulement ; paramètres explicitement choisis par l'organisateur avant le départ ; une découverte par phrase et par agence qui la rapporte, sans multiplication entre collègues. |
| Checkmate / M12 | Une lettre privée et une position par agent, accessibles à la clôture de son parcours ; assemblage collectif dans l'ordre des positions actuellement actives ; un seul champ de mot de passe remplace les quatre anciennes réponses dans les nouvelles parties activant cette option. |

Le modèle de scores reste `score = personalPoints + agencyBonus`. Un bonus net négatif après pénalité ou vol est admis ; le final ajoute sa récompense sans changer les contributions personnelles. **Eyes Only / M04 reste sans prorata.**

## Préparer une nouvelle session de recette

Dans le formulaire de nouvelle partie, choisir le mode de test EXPLICIT (QR historiques) ou SECURE (jeu de QR sécurisé installé et vérifié sur papier), puis confirmer les avertissements existants. Les destinations dirigées de Course Express sont alors activées.

Cocher **Activer le nouveau Checkmate par lettres**, puis choisir explicitement la règle de remise de la lettre. L'option reste décochée par défaut pour éviter de convertir silencieusement les demandes précédentes :

- **Parcours traité / TREATED** : toutes les missions personnelles figées à la création doivent être réussies, échouées ou abandonnées ; Family Reunion doit obligatoirement être réussie. Ce choix évite qu'un simple échec de chrono bloque le final.
- **Toutes réussies / SUCCESS_ONLY** : chaque mission personnelle doit être réussie. Un échec ou un abandon peut donc bloquer le final ; cet avertissement apparaît dans l'interface.

Ces deux règles sont des options de conception rendues explicites, pas des précisions attribuées à l'utilisateur. Ne pas modifier les missions activées pendant cette recette : le final conserve la liste et sa récompense enregistrées à la création.

Pour Info collectée, ouvrir le panneau organisateur de la session READY, lire sa configuration, puis choisir le montant de pénalité, la tolérance et le délai avant d'activer la fonction. Aucun montant n'est prérempli. Les références de phrases sont conservées dans un document privé ; les règles `agencies` sont devenues réservées à l'organisateur. **Code et règles Firestore doivent être livrés ensemble après validation.**

## Détails du final à lettres

La lettre et sa position sont conservées dans un registre serveur privé. Le joueur ne reçoit que sa propre lettre, jamais le registre ou les lettres de ses collègues. Une notification individuelle idempotente est prévue à la clôture de son parcours ; la lecture du panneau retrouve sa lettre même si cette notification tarde.

Le mot de passe est une suite de lettres, pas nécessairement un mot du dictionnaire. La chaîne collective doit également avoir atteint la fin de M11 (COMPLETE, FAILED ou DISABLED) avant sa validation.

Un départ retire la position du joueur de la combinaison attendue, sans changer les autres lettres. L'interface affiche les positions restantes. Un retardataire ajoute une position et doit clôturer son parcours ; une révision d'effectif périmée est refusée. Après le paiement du final, une arrivée ne déclenche pas un deuxième paiement dans le nouveau module. Le comportement de l'ensemble des anciens déclencheurs collectifs reste à vérifier, voir les points ouverts ci-dessous.

La récompense, la mission, son reçu et l'événement de réussite sont enregistrés dans la même transaction. Une réponse réseau perdue ne permet pas de payer deux fois le bonus. Ni mot de passe ni liste de lettres dans les reçus ou événements. Le délai entre essais finaux est de trois secondes par agence.

## Vérifications effectivement exécutées

| Périmètre | Référence vérifiée | Résultat lu dans le journal |
| --- | --- | --- |
| Réunion Course Express + Info collectée | Run `37299815322`, job `111729599994` ; code intégré `24d628f62ad00bd1fd0930d5ecbb469a3f8380d7` | 986 réussites, 0 échec, 0 ignoré, 3 TODO, soit 989 entrées. |
| Ajout du final indépendant et régression des trois évolutions | Run `37300572423`, job `111732046276` ; code intégré `85b9364e432076c3afd703ab7ff8bf722276c2bd` | **1 008 réussites, 0 échec, 0 ignoré, 3 TODO**, soit 1 011 entrées. |

La seconde passe ajoute 22 contrôles groupés : 14 serveur et 8 interface. Création et reprise idempotentes, paramètres explicites, admission tardive, confidentialité des réponses, notification unique, clôture des dossiers, règle des échecs/abandons, ancienne saisie refusée, final unique, bonus net négatif, départs/arrivées, temporisation, pause/fin, changement de propriétaire, incohérences, rollback et relance de transaction sont couverts dans ces simulations.

Les vrais handlers et modules sont exécutés, avec **Firestore et DOM simulés**. Ce ne sont pas des essais d'émulateur, de navigateur réel, de caméra ou de téléphone. La première tentative de workflow a été refusée pour une condition YAML mal citée ; le YAML a été corrigé avant les deux exécutions réussies. Aucun test métier n'a été retiré pour obtenir ces résultats.

La préparation d'un test de règles sur émulateur a été interrompue : l'outil a bloqué l'écriture du test complet. Le fichier partiel et ses dépendances inutilisées ont été retirés. **Aucun test d'émulateur n'a été exécuté ni déclaré réussi.**

Les deux scripts ponctuels d'intégration ont été retirés. Le workflow final `.github/workflows/release-v2.yml` ne dispose que de `contents: read` et n'enregistre plus de commits. Il n'utilise aucun secret Firebase et ne déploie rien. Lire aussi le résultat des checks sur le dernier commit ou celui de comparaison de la PR, pas seulement les anciens runs.

## Points ouverts avant mise en service

Les trois TODO historiques restent visibles : comportement transversal des missions collectives déjà terminées lors des arrivées tardives ; concurrence des activations M11 ; confidentialité des protocoles et du roster vérifiée sur émulateur. Le nouveau final couvre son propre reçu, mais ne certifie pas les autres mécanismes collectifs.

Restent aussi la recette réelle joueur/organisateur sur plusieurs téléphones et navigateurs, les scans papier/caméra, les coupures réseau, la chaîne collective complète et les règles inter-agences. La collection `agencyMissions` garde son ancienne règle de lecture ; aucune certification générale de confidentialité n'est déduite du registre privé de Checkmate. Une campagne de concurrence réelle et le contrôle des dépendances de production n'ont pas été effectués.

**Ce candidat rassemble les trois évolutions demandées ; il n'est pas déclaré prêt pour un événement ou pour remplacer immédiatement la production.** Les anciennes sessions ne sont pas converties. La suite doit partir de cette branche et traiter ces validations, pas réimplémenter les trois évolutions ni réintroduire le prorata M04.

## Sources de vérification

- https://github.com/gkerckhofs-a11y/spyparty/actions/runs/37299815322
- https://github.com/gkerckhofs-a11y/spyparty/actions/runs/37300572423
- `functions/lib/checkmate-letters.js`, `functions/lib/collected-info.js`, `functions/lib/course-express-destinations.js` et leurs handlers/tests dans cette branche.
- Firebase, documentation officielle consultée le 5 octobre 2026 : https://firebase.google.com/docs/firestore/manage-data/transactions ; https://firebase.google.com/docs/rules/unit-tests ; https://firebase.google.com/docs/emulator-suite/connect_firestore . Ces références décrivent les mécanismes et ne constituent pas des tests de ce dépôt.
