# Spy Party Firebase — Adaptive Intelligence Build 0.7

## Principe
The Courier (M08) et Loose Lips (M09) ne demandent plus la même réponse à tous les joueurs.
Lors de la création d'une session, Firebase génère deux réseaux de renseignements adaptés à la taille réelle de la partie.

Chaque joueur :
- détient un mot de passe de courrier ;
- détient un nom d'opération ;
- recherche une autre valeur que celle qu'il possède ;
- reçoit un indice (par défaut : nombre de lettres + première lettre).

Le dashboard indique combien de renseignements différents ont été générés, combien de porteurs existent par valeur et le nombre maximal de chercheurs sur une même valeur.

## Échelle automatique
- 12–19 joueurs : 4 valeurs différentes ;
- 20–29 : 6 ;
- 30–49 : 10 ;
- 50–79 : 14 ;
- 80–120 : 20.

Comme chaque joueur reçoit une valeur du réseau, cela produit naturellement environ 3 à 6 porteurs par renseignement selon la taille de la partie.

## Sécurité
La vraie réponse recherchée n'est pas stockée dans le document joueur. Le joueur ne reçoit que l'indice et le nombre de porteurs. La réponse attendue est conservée dans `privateIntelObjectives`, inaccessible par les règles Firestore côté joueur.

## Installation
Ce build doit être appliqué sur le projet 0.6 ACTUEL afin de préserver les hotfixes faits pendant les tests (notamment scanner QR / infiltration).
Utiliser le patch fourni puis `./DEPLOY_BUILD_0_7.sh`.

## Installation sur le projet actuel
Le ZIP est un **patch**, pas un remplacement complet du projet. Il préserve donc les hotfixes ajoutés pendant les tests (scanner QR, etc.).

Depuis `~/SPY_PARTY/spy_party_firebase_v01` :

```bash
unzip -o Spy_Party_Firebase_ADAPTIVE_INTEL_BUILD_0_7_PATCH.zip
chmod +x APPLY_BUILD_0_7.sh DEPLOY_BUILD_0_7.sh
./APPLY_BUILD_0_7.sh
./DEPLOY_BUILD_0_7.sh
```

Après déploiement : créer une **nouvelle session**. Une session déjà créée avant le BUILD 0.7 ne possède pas les objectifs personnalisés.
