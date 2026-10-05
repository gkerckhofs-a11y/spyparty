# Accès et préparation de la livraison Firebase

Contrôle du 5 octobre 2026. Ce document constitue un point de reprise, pas une autorisation de déployer ni une certification de mise en service.

## Demande

Travailler directement dans `gkerckhofs-a11y/spyparty`, sans demander à l'utilisateur d'effectuer les modifications de code dans Cloud Shell. Objectif : une version consolidée et testée à mettre en ligne sur Firebase. Préserver l'exception Eyes Only / M04 sans prorata.

## Accès effectivement contrôlés

- Lecture du dépôt privé, des fichiers, des propositions de modification, des workflows et des journaux GitHub Actions : réussie.
- Écriture : ce document est ajouté directement sur la branche existante `feature/course-express-assigned-pair`. Le succès du commit et sa relecture constituent le contrôle d'écriture ; aucune modification métier n'est incluse.
- Déclenchement des tests : le workflow `course-destinations.yml` écoute les pushes sur cette branche. Le résultat de la nouvelle exécution devra être lu après le commit ; ne pas déduire son succès d'un ancien run.
- Configuration lue : `.firebaserc` cible `spy-party-b48ad`. `firebase.json` déclare les Functions dans `functions/` avec Node.js 22, le Hosting dans `public/`, les règles `firestore.rules` et les index `firestore.indexes.json`.
- Accès direct au projet Google Cloud/Firebase et droit de déployer depuis cette connexion : NON VÉRIFIÉS. La configuration d'un projet dans le dépôt ne prouve pas l'authentification ou ses permissions. Aucun connecteur Firebase n'a été trouvé dans la recherche de connecteurs effectuée pendant ce contrôle ; cela ne prouve pas l'absence de toute intégration externe.
- Aucun secret ou jeton de production n'a été demandé, affiché volontairement ou ajouté au dépôt. La présence ou l'absence de secrets de déploiement dans les paramètres GitHub n'a pas été vérifiée.

## Résultat de tests réellement lu avant ce commit

PR #30, tête `01110183592081f296958d69293e474df44fb5f2`.
Run de PR `37296404750`, job `111718548104`, terminé avec succès le 5 octobre 2026. Le journal montre le checkout du commit de comparaison de PR `a72296f2ce7303b44aad340130eb8fb30e7f1d0a`, sans fusion réelle de la branche cible.

Résultat : **965 réussites, 0 échec, 0 test ignoré, 3 TODO**, soit 968 entrées. Vérifications de syntaxe réussies. Tests avec Firestore et DOM simulés : ce résultat n'est pas un test sur émulateur, navigateur réel, téléphone ou service Firebase de production.

Sources du contrôle :
- https://github.com/gkerckhofs-a11y/spyparty/pull/30
- https://github.com/gkerckhofs-a11y/spyparty/actions/runs/37296404750
- `.github/workflows/course-destinations.yml` au commit `01110183592081f296958d69293e474df44fb5f2`.

## Ne pas confondre les branches avec une livraison complète

L'état observé des PR #26, #29 et #30 est ouvert et en brouillon, sans fusion. Course Express (#30) et Info collectée (#29) partent toutes deux de `feature/infiltration-score-consistency` : l'une n'inclut pas automatiquement l'autre. Le candidat Gameplay V2 (#26) part d'une base antérieure et annonce aussi des règles de jeu différentes sur certains points. Son descriptif ne suffit pas à prouver sa compatibilité avec les travaux plus récents.

Conséquence : ne pas refaire Course Express, ne pas annoncer Info collectée inexistante dans tout le dépôt, et ne pas fusionner aveuglément les trois propositions. Comparer les changements, réunir les évolutions retenues et résoudre explicitement les divergences de pénalité, d'unicité et de final avant une livraison commune. Le contrôle d'accès n'a fusionné aucune de ces branches.

## Conditions avant de qualifier la version de déployable

1. Un commit candidat unique comprenant les trois évolutions retenues, les correctifs précédents et leurs dépendances ; pas une collection de PR divergentes.
2. Tests de régression sur ce commit exact ; analyse des TODO et correction ou justification des anomalies restantes.
3. Validation des règles de sécurité avec l'émulateur et tests d'intégration, notamment la confidentialité des phrases adverses et les écritures de scores.
4. Recette joueur et organisateur : admission, QR, Course Express, phrases collectées, lettres finales, pause/reprise/fin, reconnexion, départs et retardataires. Vérification sur navigateur et téléphone, sans assimiler les doublures à des appareils réels.
5. Contrôle des dépendances, de la configuration et du périmètre exact à déployer. Vérifier l'état réel de Firebase avant remplacement ; ne pas déduire cet état des seules sources GitHub.
6. Authentification de déploiement vérifiée avec les permissions nécessaires, point de retour arrière identifié, traitement des anciennes sessions documenté et accord explicite avant modification de la production.

La préparation du code ne nécessite pas de donner des droits de production au chat. La publication peut rester une opération de l'utilisateur depuis son environnement Firebase autorisé. Un accès GitHub ne confère pas automatiquement les droits Google Cloud.

Références officielles consultées le 5 octobre 2026 :
- Firebase CLI, authentification des environnements CI : https://firebase.google.com/docs/cli
- Permissions Firebase : https://firebase.google.com/docs/projects/iam/permissions
- Rôles par produit : https://firebase.google.com/docs/projects/iam/roles-predefined-product

La CLI recommande les Application Default Credentials pour la CI ; ne pas demander de clé privée ou de jeton à copier dans une conversation ou dans le dépôt.

## Limite de ce contrôle

Aucun changement de code de jeu, de règle Firestore, de données, de configuration de production ou de workflow de déploiement. Aucune fusion dans `main`, aucune migration, aucun appel Firebase réel et aucun déploiement. La mise en ligne et la disponibilité pour un événement ne sont pas déclarées acquises.
