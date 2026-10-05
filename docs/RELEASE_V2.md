# Spy Party — candidat unifié V2

Mise à jour du 5 octobre 2026 après reprise de l'interruption. Branche unique : `release/spy-party-v2`, PR31. La publication Firebase reste manuelle, effectuée par Guilz. Aucun déploiement, opération sur des données réelles, migration, seed ou fusion dans main.

## Évolutions réunies

La base est PR30, commit 911965cdf19eb994cc4221f00d0d30ec04fe1d7a, comprenant Course Express et les gains de contacts/Infiltration des PR27/28. Info collectée provient de PR29, commit 36fa85a5f7222e20384972adbb3a83189560d407. Checkmate est un module indépendant : les anciens calculs divergents du candidat PR26 ne sont pas importés.

| Évolution | Fonctionnement |
| --- | --- |
| Course Express / M13 | Deux lieux distincts, nommés, aléatoires et persistants par agent ; attribution au démarrage avec le chrono ; ordre libre ; seuls leurs QR comptent ; aucun nouveau tirage après reconnexion. |
| Informations collectées | Phrase complète et agence adverse ; tolérance bornée ; pénalité sur la cible seulement ; paramètres explicites avant le départ ; une découverte par phrase et par agence qui la rapporte, sans multiplication entre collègues. |
| Checkmate / M12 | Une lettre privée et une position par agent à la clôture du parcours ; assemblage collectif dans l'ordre des positions actives ; un seul mot de passe remplace les quatre anciennes réponses lorsque la nouvelle option est activée. |

Le total reste score = personalPoints + agencyBonus. Le bonus net peut être négatif après une pénalité ou un vol ; le final ajoute sa récompense sans réécrire les contributions personnelles. **Eyes Only / M04 reste sans prorata.**

## Nouvelle session de recette

Sur l'environnement de test, choisir EXPLICIT avec les QR historiques ou SECURE avec un jeu de QR installé et vérifié sur papier. Confirmer les avertissements existants. Les destinations dirigées de Course Express sont alors activées.

Cocher « Activer le nouveau Checkmate par lettres », puis choisir explicitement sa règle. L'option reste décochée par défaut pour ne pas convertir silencieusement les anciennes demandes :

- **TREATED / parcours traité** : chaque mission personnelle figée à la création doit être réussie, échouée ou abandonnée ; Family Reunion doit être réussie.
- **SUCCESS_ONLY / toutes réussies** : chaque mission personnelle doit être réussie. Un échec ou un abandon peut bloquer le final, comme l'indique l'interface.

Ce sont des options explicites de conception, pas des précisions attribuées à l'utilisateur. Ne pas modifier les missions activées pendant cette recette : le final conserve la liste et sa récompense enregistrées à la création.

Info collectée s'active séparément dans le panneau organisateur de la session READY : choisir le montant de pénalité, la tolérance et le délai. Aucun montant n'est prérempli. Les références sont privées ; le master agencies est réservé à l'organisateur. Le solde ne devient pas négatif ; une découverte à solde nul est consommée, sans prélèvement ultérieur.

## Final à lettres

Chaque joueur ne reçoit que sa propre lettre, pas celles des collègues. Une notification individuelle idempotente est prévue à la clôture du parcours ; le panneau permet aussi de retrouver la lettre. Le mot de passe est une suite de lettres, pas nécessairement un mot du dictionnaire. La fin de M11 (COMPLETE, FAILED ou DISABLED) reste requise.

Un départ retire sa position de la combinaison attendue sans changer les autres lettres. Un retardataire ajoute sa position et doit clôturer son parcours ; une révision d'effectif périmée est refusée. Après paiement du final, une arrivée ne produit pas un second bonus. La récompense, la mission, le reçu et l'événement sont enregistrés ensemble ; ni mot de passe ni lettres dans les reçus/événements. Le délai entre essais est de trois secondes par agence.

## Fiabilisation après l'interruption

Le code 9586f64e3e09cf93287b9e90573506805103d64b ajoute l'activation transactionnelle de M11, la conservation des missions collectives terminées et la confidentialité des missions d'agence. Le listener du joueur reste en temps réel et filtré par agence, mais attend maintenant une autorisation serveur liée au propriétaire réel de sa carte. Départ ou changement de propriétaire invalide les anciens accès.

**Functions, interface et règles Firestore doivent être livrées ensemble.** Les nouvelles règles ne doivent pas être publiées seules devant un ancien frontend qui ne demande pas l'autorisation.

## Résultats enregistrés

Historique : intégration des deux premières évolutions, run 37299815322, 986 réussites ; ajout Checkmate, run 37300572423, 1 008 réussites. Ces passes utilisaient uniquement des doublures Firestore/DOM et conservaient trois TODO.

La reprise a retrouvé les sept premiers tests de règles réellement réussis sur l'émulateur (run 37302985039), puis ajouté et exécuté la couverture collective et inter-agences. **Run 37316604977, job 111784811408 : 1 028 tests de régression réussis et 15 tests sur le vrai émulateur Firestore réussis ; aucun échec, ignoré ou TODO dans ces deux suites finales.** Les trois anciens TODO ont désormais une couverture exécutée.

Le détail des corrections, les incidents de workflow et les limites sont dans [RELEASE_SAFETY_2026-10-05.md](RELEASE_SAFETY_2026-10-05.md). Les workflows finaux sont en lecture seule, sans secret Firebase ni déploiement. Vérifier leurs résultats sur la tête exacte de la branche ou le commit temporaire de comparaison de la PR.

## Avant la production

L'audit npm des dépendances de production verrouillées signale neuf entrées modérées, aucune élevée ou critique dans le run cité. Certaines corrections proposées changent la version majeure des SDK ; aucune mise à jour forcée dans cette passe. Leur examen et les tests des corrections retenues restent à effectuer.

Les tests d'intégration utilisent le véritable SDK Admin et Firestore local, mais remplacent l'enregistrement Functions et Auth. Ils ne constituent pas un essai HTTP complet, une campagne cloud à 120 joueurs ou une partie sur téléphone. Restent la chaîne complète joueur/organisateur, les vrais QR, le réseau dégradé, les reconnexions et la recette sur appareils, dans un projet Firebase de test distinct.

Aucun projet de test hébergé n'a été créé. demo-spy-release-ci est uniquement un identifiant local d'émulateur. La cible par défaut du dépôt reste spy-party-b48ad : ne pas lancer de publication générale sur cette base sans préparer l'environnement et valider la recette. Les anciennes sessions ne sont pas converties.

**Ce candidat rassemble les fonctionnalités et ferme les trois anciennes réserves automatiques dans les cas testés ; il n'est pas déclaré prêt à remplacer la production.** Continuer sur cette branche, sans réimplémenter les trois évolutions ou réintroduire le prorata M04.

Sources de vérification : https://github.com/gkerckhofs-a11y/spyparty/actions/runs/37316604977 ; les modules, règles, tests et rapport de sécurité du dépôt. Les résultats sur les commits de nettoyage suivants sont consignés dans la PR31.
