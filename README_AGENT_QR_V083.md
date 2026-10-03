# SPY PARTY — BUILD AGENTS QR V0.8.3

Objectif
--------
Remplacer les 120 cartes agents par des QR neufs, directs Firebase, et synchroniser
les matricules + tokens + URLs dans les données de l'application.

Nomenclature canonique
----------------------
- SIS   : 001 -> 030
- CIA   : C4-01 -> C4-30
- KGB   : K12-841 -> K12-870
- SDECE : OSS101 -> OSS130

QR
--
Chaque QR encode une URL directe :
https://spy-party-b48ad.web.app/?t=<TOKEN_OPAQUE>

Les tokens sont volontairement distincts des matricules.
Le ZIP contient pour chaque agent :
- PNG noir/blanc haute définition
- SVG vectoriel
- mapping JSON
- mapping CSV

IMPORTANT
---------
1. Les QR de ce build sont FIXES : ne régénérez pas les tokens après impression.
2. Faites la migration avant d'utiliser/imprimer définitivement les cartes.
3. Le script Firestore commence en MODE AUDIT et n'écrit rien sans --apply.
4. Après la migration Firestore, créez une NOUVELLE partie avant les tests.
5. L'ancien pont Apps Script n'est plus nécessaire pour les nouvelles cartes agents.
   Les QR de lieux peuvent rester gérés séparément.

Installation dans Cloud Shell
-----------------------------
Depuis ~/SPY_PARTY/spy_party_firebase_v01 :

unzip -o Spy_Party_Firebase_AGENT_QR_BUILD_0_8_3.zip
chmod +x APPLY_AGENT_QR_V083_LOCAL.sh \
  AUDIT_AGENT_QR_V083_FIRESTORE.sh \
  APPLY_AGENT_QR_V083_FIRESTORE.sh

Étape 1 — garder les masters locaux synchronisés
------------------------------------------------
./APPLY_AGENT_QR_V083_LOCAL.sh

Étape 2 — audit Firestore, SANS ÉCRITURE
----------------------------------------
./AUDIT_AGENT_QR_V083_FIRESTORE.sh

Le script doit détecter UNE SEULE collection agents, 30 agents par agence,
et afficher un aperçu des remplacements.

Étape 3 — application Firestore
-------------------------------
Uniquement après validation de l'audit :

./APPLY_AGENT_QR_V083_FIRESTORE.sh

Étape 4 — nouvelle partie
-------------------------
Créez une nouvelle partie, puis testez :
- une carte SIS (ex. 001)
- une carte CIA (ex. C4-01)
- une carte KGB (ex. K12-841)
- une carte SDECE (ex. OSS101)
- un scan agent dans Infiltration

Sécurité
--------
Le script Firestore :
- sauvegarde les 120 documents avant écriture ;
- refuse de migrer si la collection agents n'est pas identifiée de façon unique ;
- refuse de migrer si les IDs Firestore semblent être eux-mêmes les anciens
  matricules ou tokens ;
- ne touche qu'aux champs matricule/token/URL (+ displayName simple si pertinent).

