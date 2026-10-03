# Spy Party — reprise en petits lots

Demande de Guilz : segmenter le développement après deux tentatives interrompues.
Référence fonctionnelle : ticket #2 ; prorata et renouvellement des QR de lieux approuvés dans la conversation.

## Point de reprise vérifié le 3 octobre 2026

Les branches `feature/participants-scoring-secure-qr` et `feature/session-v2-roster-scoring-secure-qr` pointaient encore vers `25e587003042e0fb56201d6948b9a2496e8cb39b`, comme la branche de nettoyage. Aucun nouveau commit de fonctionnalité n'y était enregistré. Ne pas supposer que des modifications non enregistrées sont récupérables.

Le nettoyage est dans la PR #1, non fusionnée au moment de la vérification. Les petits lots partent de sa branche, sans fusion ni déploiement automatique. Conserver les deux branches interrompues, sans les écraser.

## Règle de livraison

Une réponse traite un seul sous-lot, avec code enregistré dans Git, tests réellement exécutés et bilan de ce qui reste non intégré. Ne pas enchaîner automatiquement toute cette feuille de route. En cas de blocage, enregistrer un point de reprise avant de terminer la réponse. Aucun délai de réalisation n'est garanti.

| Lot | Périmètre limité | Critère principal |
| --- | --- | --- |
| 01 | Calcul pur du prorata | Module et tests, sans changement des gains réels. |
| 02 | État de participation explicite | Un verrouillage d'écran ou un changement de terminal ne modifie pas l'effectif. |
| 03 | Inscription selon les cartes et retardataires | 35 prévus / 32 inscrits = 32 participants ; pas de place héritant de la progression d'autrui. |
| 04 | Récupération de terminal par l'organisateur | Reprise contrôlée, ancien terminal révoqué, progression et effectif inchangés. |
| 05 | Retrait / démission et Full Cell | Historique conservé, pas de bonus répété ni de mission terminée rouverte. |
| 06a | Départ pendant M11 | Réattribuer le code nécessaire sans réinitialiser codes, validations ou chrono. |
| 06b | Dépendances des autres missions | Contacts et renseignements non bloquants ; traiter séparément chaque mécanique. |
| 07 | Routage explicite du scan | La mission choisie reste prioritaire même si une autre utilise le même lieu. |
| 08a | Vérification serveur des QR de lieux | Jeton opaque et autorisations ; Dxx seul ne valide rien. |
| 08b | Interface et nouveaux QR | Retirer la saisie manuelle des lieux ; ne pas retirer les réponses ni matricules. |
| 09 | Intégration du score et journal | Effectif capturé transactionnellement, attribution unique, transferts distincts, aucun recalcul historique. |
| 10 | Recette d'intégration et permissions | Émulateur, concurrence et parcours navigateur ; appareils réels explicitement séparés. |

Les droits de lecture/écriture doivent être traités avec chaque API concernée ; la recette finale ne remplace pas ces contrôles. Une étape reste divisible si son périmètre est trop important. Les politiques d'effectif minimal et de redistribution gardent les limites du ticket #2.

## Lot 01 — réalisé

- `functions/lib/scoring.js` : calcul personnel `points × 10 / participants`, score personnel brut conservé, bonus collectif non pondéré.
- Capture immuable de la valeur brute, contribution, version de règle et effectif utilisé, sérialisable en JSON.
- Refus des valeurs invalides, d'un effectif nul et des dépassements numériques ; aucun arrondi d'affichage dans le calcul.
- `tests/scoring.test.mjs` : 16 tests exécutés localement sous Node 22.16.0, 16 réussites, aucun échec ou TODO. Ils importent le vrai module.
- Workflow dédié en lecture seule pour exécuter les nouveaux tests et la suite existante, sans identifiants Firebase ni déploiement.

### Limites exactes

**Ce module n'est pas encore appelé par le moteur : aucun score affiché ou stocké n'est modifié.** Il n'implémente ni le registre des participants, ni l'éligibilité aux récompenses, ni les transactions, ni la déduplication des gains. Le lot 09 doit intégrer ces garanties ; les tests de snapshots ne prouvent pas leur présence en production.

Le calcul conserve la précision des nombres JavaScript, pas une arithmétique rationnelle exacte. Les tests de fractions utilisent une tolérance. Arrondir seulement à l'affichage lors de l'intégration.

Une agence vide ne doit pas gagner de bonus collectif : cette vérification appartient à l'éligibilité côté moteur, pas au calcul pur d'une valeur. Infiltration/vols sont des transferts distincts, pas des récompenses négatives à passer dans ces fonctions.

Reproduction : `node --check functions/lib/scoring.js` puis `node --test tests/scoring.test.mjs`.

Prochaine passe : lot 02 uniquement. Aucun code de cette feuille de route n'est déployé dans `spy-party-b48ad`.
