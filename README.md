# Spy Party

Jeu d'espionnage multi-agences du Ludificateur. Cette branche nettoie le dépôt importé depuis Cloud Shell, sans déployer ni réinitialiser la production.

## Code actif

- `functions/index.js` : moteur serveur, Cloud Functions Node.js 22.
- `public/index.html`, `public/app.js`, `public/styles.css` : interface joueur et organisateur.
- `public/assets/`, `public/vendor/` : visuels et lecteur QR.
- `firestore.rules`, `firestore.indexes.json`, `firebase.json` : configuration versionnée.
- `data/`, `qr-agents/` : données maîtres et cartes existantes, conservées sans régénération.
- `tools/`, `legacy-appscript/`, `legacy-export/` : outils et sources historiques. Certains outils modifient Firestore : ne pas les lancer pour un simple contrôle.
- `tests/` : tests du véritable code serveur avec doublures locales, sans accès Firebase.
- `docs/AUDIT_2026-10-03.md` : résultats, risques ouverts et limites de l'analyse.

## Contrôles sans production

Depuis la racine, avec Node.js 22 :

```sh
node tools/audit-repository.mjs
node --test tests/runtime.test.mjs
```

Ces commandes ne nécessitent aucun identifiant Firebase. Les tests simulent Firestore en mémoire : ils ne remplacent pas une validation sur émulateur, un test de concurrence réel ou un essai sur téléphones.

Le workflow GitHub Actions vérifie la syntaxe, les appels client/serveur, les fichiers parasites et les tests. Il consulte également les avis de sécurité des dépendances verrouillées, sans les installer ni les modifier. **Il ne déploie rien.** Des avis de sécurité peuvent rester ouverts même lorsque les tests passent.

## Production et historique

`.firebaserc` pointe encore volontairement sur `spy-party-b48ad`. Ne pas lancer de déploiement, seed, migration ou script d'administration sans autorisation explicite. Un canal Hosting de prévisualisation n'isole pas automatiquement le backend : prévoir un vrai environnement de test séparé.

Le commit initial `d4e90b7fb8fe9495817946e68af8f5f8799891b8` conserve toutes les anciennes sauvegardes et versions retirées. L'historique n'est pas réécrit. Les fichiers actifs du moteur, de l'interface, les QR, les visuels et les données maîtres ne sont pas modifiés par le nettoyage.

Les anciens tests `tools/test-routes-*.mjs` sont des simulations historiques avec leur propre algorithme. Ils ne constituent pas une validation du moteur actuel; utiliser la suite `tests/runtime.test.mjs` pour les contrôles de code en place.
