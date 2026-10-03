# Spy Party Firebase — BUILD 0.8.1

Correctif ciblé de la BUILD 0.8.

## Ordre du parcours

1. **M01 Family Reunion** est toujours la première mission. L'objectif métier est de retrouver **3 collègues de la même agence**.
2. Le tirage aléatoire ne concerne plus que les missions personnelles ordinaires **M03 à M09**.
3. **M02, M10, M11 et M12** restent collectives et ne sont jamais tirées au sort.
4. **M13, M14 et M15** sont sorties du random afin de rester disponibles pour leurs mécaniques spéciales/adaptatives.
5. Le texte **« Dossier personnel clos. Votre agence a encore besoin de vous. »** est traité comme un **état final du dossier personnel**, et non comme une mission pouvant apparaître au début.

## QR terrain

Les nouvelles URL sont :

```text
https://spy-party-b48ad.web.app/?loc=TOKEN_LIEU
```

Pour produire le CSV :

```bash
node tools/build-qr-urls-081.mjs data/master.seed.json
```

## Installation

Depuis le répertoire du projet :

```bash
cd ~/SPY_PARTY/spy_party_firebase_v01
unzip -o Spy_Party_Firebase_BUILD_0_8_1_ROUTE_ORDER_QR.zip
chmod +x APPLY_BUILD_0_8_1.sh DEPLOY_BUILD_0_8_1.sh ROLLBACK_BUILD_0_8_1.sh
./APPLY_BUILD_0_8_1.sh
```

Le patch crée automatiquement une sauvegarde avant toute modification et refuse de travailler si les marqueurs de la BUILD 0.8 ne sont pas présents.

## Déploiement

```bash
./DEPLOY_BUILD_0_8_1.sh
```

Le script déploie volontairement les fonctions par petits groupes, puis le hosting, pour limiter les erreurs Firebase rencontrées lors des gros déploiements.

Après déploiement, crée une **nouvelle session** pour que les parcours soient régénérés.

## M01 = 3 collègues

Le patch tente aussi de mettre à jour `data/master.seed.json` lorsque le schéma de M01 contient déjà un champ de cible reconnu. Il n'invente pas de champ si le schéma est différent : dans ce cas, le script l'indique clairement et aucune donnée n'est écrasée à l'aveugle.
