# Spy Party — consignes de travail

- Le projet de production historique est `spy-party-b48ad`. `.firebaserc` le conserve volontairement. Aucun déploiement, seed, migration, export de données réelles ou changement d'identité sans accord explicite de l'organisateur.
- Travailler dans une branche dédiée et proposer une pull request. Ne pas fusionner automatiquement dans `main`.
- Le code actif est `functions/index.js` (serveur Node 22) et `public/app.js` (client Firebase compat). Les fichiers `data/` et les QR existants sont des données de référence, pas une preuve de l'état réel de Firestore.
- Les QR et leurs tokens opaques sont sensibles à la casse. Conserver les zéros initiaux des matricules SIS. Ne pas changer les identités, les URL ou la charte des visuels pendant un nettoyage.
- Ne jamais considérer `uid != null` comme une preuve de présence réseau. La gestion des effectifs actifs, des absents et des retardataires nécessite une règle explicite de participation.
- M12/Checkmate ne doit pas désactiver les missions personnelles. Un scan doit respecter la mission choisie; protéger toute correction par un test sur le code réellement exécuté.
- Ne pas ajouter de sauvegardes dans `public/` ou `functions/`. L'historique Git remplace les copies `before-*` et `bak-*`.
- Les scripts historiques de `tools/` peuvent écrire en production: les lire avant de les exécuter. Les tests de `tests/` doivent rester sans identifiants Firebase et sans réseau de production.
- Distinguer tests unitaires simulés, tests sur émulateur, tests navigateur et tests sur appareils réels. Un contrôle de syntaxe ne valide pas le déroulement d'une partie.
- Signaler les limites des vérifications et les anomalies non corrigées dans `docs/AUDIT_2026-10-03.md`.
