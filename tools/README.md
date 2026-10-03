# Outils — ne pas exécuter en bloc

`audit-repository.mjs` est un contrôle statique, sans accès Firebase. La suite de tests actuelle se trouve dans `../tests/`.

Les autres scripts sont conservés pour traçabilité et compatibilité avec les imports et les cartes existantes. Leur présence ne signifie pas qu'ils conviennent à une nouvelle partie :

- `seed-firestore.mjs`, `set-organizer.mjs`, `apply-agent-identities-firestore-v083.mjs`, `upgrade-build-*.mjs`, `fix-mission-scopes.mjs` et `update-player-wording.mjs` doivent être considérés comme des outils d'administration potentiellement mutateurs.
- `apply-build-*.mjs` et `build08-*-snippet.js` sont des mécanismes de patch historiques, pas la source du moteur en production.
- `test-routes-*.mjs` et `test-adaptive-intel-07.mjs` sont des tests historiques à examiner avant réutilisation. Ils ne remplacent pas les tests du code actif.
- Les scripts de QR et d'import peuvent dépendre des noms de fichiers et URL historiques. Ils n'ont pas été relancés ni déplacés pendant ce nettoyage.

Lire le script, choisir explicitement un projet de test et obtenir l'accord de l'organisateur avant toute opération qui écrit des données. Ne jamais exécuter `tools/*.mjs` dans une boucle.
