# Spy Party Firebase — BUILD 0.8.2

Cette BUILD corrige deux problèmes observés en test : la répartition des missions personnelles et la dépendance des QR imprimés à l'ancien Apps Script.

## 1. Distribution des missions : correction 0.8.2

La BUILD 0.8 utilisait un équilibrage global. Il pouvait donc arriver que plusieurs agents aient **Dead Drop** au même rang de leur parcours, même si le total final restait équilibré.

La 0.8.2 répartit désormais les missions **étape par étape**.

- M01 reste toujours la première mission.
- Les missions random ordinaires restent M03 à M09.
- M02, M10, M11 et M12 restent collectives et hors random.
- M13, M14 et M15 restent hors random pour leurs mécaniques spéciales/adaptatives.
- « Dossier personnel clos. Votre agence a encore besoin de vous. » reste un état final, jamais une mission tirée au hasard.
- Pour **7 agents ou moins**, deux agents différents ne reçoivent jamais la même mission au même rang.
- Au-delà de 7 agents, chaque rang est réparti aussi équitablement que possible : écart maximum de 1 entre les missions.
- Un même agent ne reçoit jamais deux fois la même mission dans son parcours.

Exemple avec trois agents après M01 :

```text
Agent 007 -> Dead Drop
Agent 008 -> Eyes Only
Agent 009 -> Safe Route
```

À l'étape suivante, ils sont de nouveau répartis sur trois missions différentes.

> Important : si chaque joueur reçoit 6 missions parmi un pool de 7, les parcours complets auront forcément beaucoup de missions en commun. La garantie de dispersion porte sur **la même étape du parcours**, pas sur l'absence totale de mission commune entre deux parcours.

## 2. Installation Firebase

La 0.8.2 est **cumulative** : elle peut être appliquée directement sur une 0.8 ou une 0.8.1.

Depuis :

```bash
cd ~/SPY_PARTY/spy_party_firebase_v01
```

puis :

```bash
unzip -o Spy_Party_Firebase_BUILD_0_8_2_BALANCED_ROUTES_LEGACY_QR.zip
chmod +x APPLY_BUILD_0_8_2.sh DEPLOY_BUILD_0_8_2.sh ROLLBACK_BUILD_0_8_2.sh
./APPLY_BUILD_0_8_2.sh
```

Le script crée une sauvegarde locale avant modification et lance le test qui reproduit le bug des trois agents.

Si tout est vert :

```bash
./DEPLOY_BUILD_0_8_2.sh
```

Ensuite, crée une **nouvelle partie** : les parcours d'une session déjà créée ne sont pas recalculés automatiquement.

## 3. Conserver les anciens QR imprimés

Les QR existants agents et lieux pointent vers `script.google.com`. Ils ne peuvent pas être modifiés à distance, mais on peut conserver **exactement ces QR** en transformant l'ancien Apps Script en passerelle.

Le fichier à utiliser est :

```text
legacy-appscript/LEGACY_QR_REDIRECT.gs
```

La procédure détaillée est dans :

```text
legacy-appscript/README_LEGACY_QR_BRIDGE.md
```

Il faut mettre à jour **le déploiement Apps Script existant**, et non en créer un nouveau. Ainsi l'URL déjà imprimée sur les cartes reste identique, mais elle renvoie immédiatement vers Firebase.

## 4. Futures réimpressions

Quand tu réimprimeras naturellement le matériel, tu pourras utiliser directement Firebase et ne plus passer par Apps Script.

Pour produire un CSV contenant les URL directes de tous les agents et lieux :

```bash
node tools/build-all-qr-urls-082.mjs data/master.seed.json
```

Le fichier produit sera :

```text
data/qr-urls-build-082.csv
```

Format agent :

```text
https://spy-party-b48ad.web.app/?t=TOKEN_AGENT
```

Format lieu :

```text
https://spy-party-b48ad.web.app/?loc=TOKEN_LIEU
```
