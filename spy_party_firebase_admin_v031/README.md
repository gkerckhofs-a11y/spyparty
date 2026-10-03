# Spy Party Firebase — Admin Studio Build 0.3

Ce build part du Full Game Engine 0.2 et ajoute un studio de paramétrage directement dans le dashboard organisateur.

## Ce que tu peux modifier sans recoder

### Général
- nom du jeu ;
- époque / sous-titre ;
- minimum / maximum de joueurs ;
- nombre maximum de missions personnelles actives simultanément.

### Agences
- nom affiché ;
- couleur ;
- phrase d'approche ;
- phrase de confirmation ;
- geste de reconnaissance ;
- option pour pousser immédiatement le protocole dans la session active.

### Missions M01 à M12
Pour toutes les missions :
- active / inactive ;
- nom ;
- icône ;
- texte d'instruction joueur ;
- points joueur ;
- points agence ;
- prérequis pour les missions personnelles.

Paramètres spécifiques selon la mission :
- M01 : nombre de contacts requis ;
- M03/M04/M06/M10/M11 : lieu QR ;
- M04/M06/M08/M09/M11 : réponse attendue ;
- M05 : route complète ;
- M10 : nombre de participants + fenêtre en secondes ;
- M11 : minute d'activation, transmission, question, aide ;
- M06/M11 : renseignement débloqué et visibilité ;
- M12 : CIBLE / LIEU / HEURE / CODE.

### Lieux
- nom ;
- actif / inactif ;
- URL d'image ;
- notes organisateur.

## Comportement

Les missions sont relues depuis Firestore par le moteur Firebase. Une modification de mission est donc publiée sans redéployer le code.

Les métadonnées publiques des missions sont envoyées en temps réel vers les terminaux de la session active. Les protocoles d'agence peuvent également être poussés dans la session active.

Les points déjà attribués à une mission terminée ne sont pas recalculés rétroactivement lorsqu'on change son barème.

## Correctifs conservés

- SIS 007 reste affiché `007`.
- Les codes `7` et `007` sont reconnus correctement pour un agent SIS.
- Les tests dans plusieurs onglets gardent une identité joueur propre à chaque onglet.

## Installation

Depuis le répertoire actuel :

```bash
cd ~/SPY_PARTY/spy_party_firebase_v01
unzip -o Spy_Party_Firebase_ADMIN_STUDIO_BUILD_0_3.zip
node --check functions/index.js
node --check public/app.js
node tools/check-build.mjs
firebase deploy --only functions,hosting
```

Pas de reseed Firestore nécessaire.

## Utilisation

Dashboard :

`https://spy-party-b48ad.web.app/?organizer=1`

Le bloc **Studio de paramétrage** se trouve dans le dashboard organisateur.

Pendant une vraie partie, évite de changer la mécanique d'une mission déjà en cours. Pour les tests, au contraire, c'est prévu pour accélérer les ajustements.

## BUILD 0.3.1 — Rapatriement des visuels Apps Script

Le build contient `tools/import-legacy-images.mjs`.

Depuis `tools/` :

```bash
npm install
node import-legacy-images.mjs
```

Le script cherche d'abord le dernier `data/spy_party_firebase_export_*.json`, puis `data/master.from-legacy.json`.
Il récupère les références d'images de CONFIG, AGENCIES, MISSIONS et LOCATIONS, télécharge les images accessibles dans `public/assets/legacy/`, met à jour Firestore et répercute les visuels dans la session active.

Ensuite :

```bash
cd ..
firebase deploy --only functions,hosting
```

Un rapport est enregistré dans `public/assets/legacy/manifest.json`.
