# Spy Party Firebase — BUILD 0.8

## Objectif

Le BUILD 0.8 ajoute un **parcours personnel aléatoire et équilibré** afin de mieux répartir les joueurs sur le terrain et de réduire les concentrations devant les mêmes QR codes.

La règle appliquée est volontairement simple :

- **M01** reste toujours la mission d'ouverture ;
- **M12 Operation Checkmate** reste toujours la mission finale ;
- les missions collectives **M02, M10, M11 et M12** ne participent jamais au tirage ;
- le pool de missions personnelles aléatoires est **M03, M04, M05, M06, M07, M08, M09, M13, M14 et M15** ;
- l'organisateur choisit **0 à 10 missions aléatoires par joueur** avant de créer la partie ;
- le moteur équilibre les occurrences : les missions les moins distribuées sont prioritaires, puis l'ordre est mélangé par joueur.

## QR de terrain Firebase

Le client accepte les URL :

```text
https://spy-party-b48ad.web.app/?loc=TOKEN_LIEU
```

Le téléphone doit avoir ouvert au moins une fois le QR personnel de l'agent afin que `SPY_AGENT_TOKEN` soit connu localement. Si ce n'est pas le cas, l'application l'indique au joueur.

Pour générer une liste CSV des nouvelles URL à partir du master :

```bash
node tools/build-qr-urls-08.mjs data/master.seed.json
```

Le fichier produit est :

```text
data/qr-urls-build-08.csv
```

## Installation dans Cloud Shell

Depuis :

```bash
cd ~/SPY_PARTY/spy_party_firebase_v01
```

Place le ZIP du BUILD 0.8 dans ce répertoire, puis :

```bash
unzip -o Spy_Party_Firebase_BUILD_0_8_RANDOM_ROUTES.zip
chmod +x APPLY_BUILD_0_8.sh DEPLOY_BUILD_0_8.sh ROLLBACK_BUILD_0_8.sh
./APPLY_BUILD_0_8.sh
```

Le script :

1. vérifie qu'il est exécuté à la racine du projet ;
2. sauvegarde `functions/index.js` et `public/app.js` dans `backups/build_0_8_YYYYMMDD_HHMMSS/` ;
3. vérifie les ancres attendues du moteur 0.7 ;
4. refuse de modifier le projet si une ancre essentielle manque ;
5. applique le patch ;
6. lance `node --check` ;
7. teste l'algorithme de répartition sur 120 joueurs et plusieurs longueurs de parcours.

## Déploiement

```bash
./DEPLOY_BUILD_0_8.sh
```

Ensuite, **crée une nouvelle session** : les parcours sont affectés à la création de la session.

## Retour arrière

```bash
./ROLLBACK_BUILD_0_8.sh
firebase deploy --only functions,hosting
```

Le rollback restaure la sauvegarde BUILD 0.8 la plus récente.

## Données ajoutées sur les joueurs

Le patch ajoute, dans `sessions/{sessionId}/players/{player}` :

- `routeVersion: "0.8"`
- `randomMissionCount08`
- `randomMissionIds08`
- `missionRoute08`
- `routeAssignedAt08`

La session et `runtime/active` reçoivent également la configuration et le bilan de distribution.

## Fonctions Cloud ajoutées

- `assignRandomMissionRoutes08` : réservée à l'organisateur ; génère tous les parcours de la session.
- `getMyMissionRoute08` : renvoie au joueur son parcours.

`acceptMission` reçoit aussi un garde-fou : une mission personnelle qui n'appartient pas au parcours du joueur est refusée. Les missions collectives restent hors de ce filtre.

## Sécurité du patch

Ce paquet est un **patch protégé** : il ne contient pas une copie supposée de ton `functions/index.js` ou de ton `public/app.js`. Il modifie les fichiers réellement présents dans Cloud Shell uniquement si les ancres attendues sont retrouvées. C'est volontaire pour ne pas écraser les évolutions déjà présentes dans le BUILD 0.7.
