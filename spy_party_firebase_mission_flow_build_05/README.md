# Spy Party Firebase — Mission Flow Build 0.5

Ce build ajoute les mécaniques de **rapidité QR** et d'**infiltration** au parcours séquentiel du build 0.4.

## Nouvelles missions

- **M13 · Course Express** : scanner 2 QR de terrain distincts en 5 minutes par défaut.
- **M14 · Infiltration** : bluffer un agent d'une autre agence et scanner sa carte. Par défaut : +30 points personnels, +80 points agence et révélation de la phrase d'approche de l'agence compromise.
- **M15 · Triangulation** : scanner 3 QR de terrain distincts en 7 minutes par défaut.

Les deux missions de rapidité utilisent le moteur générique `QR_RACE`. Le Studio permet de modifier : durée, nombre de QR, liste de points autorisés et ordre imposé ou libre. À zéro, la mission passe en **ÉCHOUÉE**, rapporte 0 point et la suivante est automatiquement attribuée. La pause générale fige le chrono.

## Infiltration

Le scanner intégré accepte une **carte agent** pendant Infiltration. La cible doit appartenir à une autre agence. Une même carte ne rapporte qu'une fois à une agence attaquante. La victime n'a rien à confirmer.

Le Studio permet de choisir le renseignement récupéré :
- phrase d'approche ;
- phrase de confirmation ;
- geste de reconnaissance ;
- un élément aléatoire du protocole.

Si le navigateur ne dispose pas du lecteur QR intégré, le joueur peut utiliser l'appareil photo normal du téléphone. Lorsqu'une carte étrangère est ouverte alors qu'un agent est déjà mémorisé sur l'appareil, Spy Party traite le QR comme une tentative d'infiltration et **ne remplace pas l'identité du joueur**.

## Parcours personnel par défaut

`Family Reunion → Dead Drop → Course Express → Eyes Only → Foreign Contact → Infiltration → Safe Route → Triangulation → Numbers Station → The Courier → Loose Lips`

Les opérations d'agence restent parallèles :

`Full Cell → Rendezvous → Flash Transmission → Operation Checkmate`

## Installation

```bash
cd ~/SPY_PARTY/spy_party_firebase_v01

unzip -o Spy_Party_Firebase_MISSION_FLOW_BUILD_0_5.zip
cp -rf spy_party_firebase_mission_flow_build_05/* .
cp -f spy_party_firebase_mission_flow_build_05/.gitignore . 2>/dev/null || true

node --check functions/index.js
node --check public/app.js
node tools/check-build.mjs
```

Résultat attendu :

`BUILD CHECK OK · MISSION FLOW 0.5 · QR RACES · INFILTRATION · INTEL REWARD · Node 22`

Puis :

```bash
firebase deploy --only functions,hosting
```

Créer ensuite une **nouvelle partie** pour une recette propre : le build ajoute trois nouvelles missions et de nouveaux états de progression. Les visuels déjà présents dans `public/assets/legacy/` ne sont pas supprimés par la copie.
