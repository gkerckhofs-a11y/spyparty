# Spy Party Firebase — Mission Flow Build 0.4

Ce build remplace l'ancien tableau de missions personnelles par un parcours séquentiel pensé pour smartphone.

## Expérience joueur

- Une seule mission personnelle est active à la fois.
- Il n'y a plus de bouton **Accepter** : le Centre transmet directement la mission suivante.
- La mission active dispose de plus de place pour son image, son briefing, son objectif et ses actions.
- Les missions de lieu peuvent ouvrir le lecteur QR directement depuis la carte mission.
- Un bouton **SCAN** permanent reste disponible dans la barre du bas pour explorer les points spontanément.
- Si le lecteur QR intégré n'est pas disponible, le joueur peut utiliser l'appareil photo du téléphone ou saisir `D01`, `D02`, etc. dans le lecteur de secours.
- Les missions personnelles M03 à M09 peuvent être abandonnées : 0 point et passage immédiat à la suivante.
- **Family Reunion / M01 ne peut pas être abandonnée**, car elle sert de tutoriel social et de moteur à Full Cell.
- Après toutes les missions personnelles terminées ou abandonnées, le terminal affiche un message invitant le joueur à aider ses collaborateurs, partager ses renseignements et répondre aux authentifications.
- Même après avoir terminé son propre parcours, un joueur peut continuer à authentifier des collègues de son agence.

## Flash Transmission

Flash Transmission n'utilise plus de déclenchement `T+55`.

La séquence devient :

1. Rendezvous est réussi par l'agence.
2. Flash Transmission démarre immédiatement.
3. Un compte à rebours apparaît sur les terminaux de l'agence.
4. Durée par défaut : **15 minutes**.
5. La durée se règle dans **Dashboard > Missions > M11 Flash Transmission**.
6. Une Pause générale gèle également ce compte à rebours.
7. À zéro, Flash Transmission passe en **ÉCHOUÉE**, rapporte 0 point et Operation Checkmate devient disponible afin de ne pas bloquer la partie.

## Studio organisateur

Le Studio 0.3.1 est conservé. Pour les missions personnelles, un nouveau champ **Ordre du parcours** permet de choisir la succession des missions.

Pour Flash Transmission, le réglage devient :

`Durée du compte à rebours (minutes)`

Les textes, points, images, lieux, réponses et autres paramètres restent éditables depuis le dashboard.

## Visuels

Le build conserve le système 0.3.1 : les visuels déjà importés dans `public/assets/legacy/` ne sont pas supprimés lors de la copie du build dans le projet existant.

## Installation

Dans Cloud Shell :

```bash
cd ~/SPY_PARTY/spy_party_firebase_v01
```

Uploader le ZIP dans ce répertoire puis :

```bash
unzip -o Spy_Party_Firebase_MISSION_FLOW_BUILD_0_4.zip
cp -rf spy_party_firebase_mission_flow_build_04/* .
cp -f spy_party_firebase_mission_flow_build_04/.gitignore . 2>/dev/null || true
```

Contrôle :

```bash
node --check functions/index.js
node --check public/app.js
node tools/check-build.mjs
```

Résultat attendu :

`BUILD CHECK OK · MISSION FLOW 0.4 · SEQUENTIAL · QR · ABANDON · FLASH COUNTDOWN · Node 22`

Déploiement :

```bash
firebase deploy --only functions,hosting
```

## Important pour la recette

Ce build change la structure d'état des missions. Pour une recette propre, créer une **nouvelle partie** après le déploiement plutôt que poursuivre une ancienne session de test.

Parcours personnel par défaut :

`Family Reunion → Dead Drop → Eyes Only → Safe Route → Numbers Station → Foreign Contact → The Courier → Loose Lips`

Les opérations d'agence restent parallèles :

`Full Cell → Rendezvous → Flash Transmission → Operation Checkmate`
