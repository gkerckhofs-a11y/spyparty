# Spy Party — candidat unifie

Branche de travail unique : `release/spy-party-v2`.
Publication Firebase manuelle par Guilz. Aucun workflow de deploiement.

## Integration du 5 octobre 2026

- Base exacte : PR30 / `911965cdf19eb994cc4221f00d0d30ec04fe1d7a`, contenant Course Express et les gains de contacts et Infiltration des PR27/28.
- Info collectee reprise de PR29 / `36fa85a5f7222e20384972adbb3a83189560d407`, sans reprendre les anciens calculs contradictoires de PR26.
- Deux lieux nommes attribues a l'activation de Course Express, attribution et chrono persistants. L'ordre des scans est libre.
- Info collectee : penalite, tolerance et delai choisis explicitement avant le depart dans le panneau organisateur. Une decouverte par phrase et par agence qui la rapporte ; aucune penalite repetee par les collegues. Le solde ne devient pas negatif et une decouverte a zero est consommee.
- Le total reste `score = personalPoints + agencyBonus` ; le bonus net peut etre negatif. Eyes Only / M04 reste sans prorata.

Le final a lettres de PR26 ne doit pas etre fusionne avec son ancien module de penalites, ni ses versions precedentes des gains. Il fait l'objet d'une reprise isolee dans ce candidat.

## Etat des verifications

Lire les resultats GitHub Actions sur le commit exact. Les tests de cette premiere integration utilisent Firestore et DOM simules ; aucun acces Firebase, aucune operation sur une partie reelle et aucune fusion dans main.
Ce document n'annonce pas l'application prete pour un evenement. La recette integrale et les verifications sur appareils restent necessaires.
