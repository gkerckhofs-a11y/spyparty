# Tableau de bord : démarrage de la création de partie

Correctif du 5 octobre 2026, sur la branche `release/spy-party-v2` et la PR31, après publication du commit `6410934` par l'organisateur (journaux fournis). Le site et les Functions de production ne sont pas modifiés par ce commit GitHub.

## Défaut identifié et périmètre

Le panneau montait avec le bouton de création désactivé et un statut vide. Il attendait un clic sur « Vérifier les modes et jeux disponibles » avant d'appeler getNewSessionOptions. Cette dépendance non expliquée pouvait faire paraître le tableau de bord bloqué. C'est un défaut reproduit du panneau, pas une preuve que toutes les causes possibles du signalement utilisateur sont écartées.

Le panneau affiche maintenant une vérification en cours et effectue automatiquement cette lecture après le montage. Un clic manuel immédiat ne la duplique pas. Une réponse indiquant READY/RUNNING/PAUSED garde le bouton désactivé et explique qu'il faut terminer la partie. Le passage observé de cette même partie bloquante à FINISHED provoque une nouvelle lecture. Aucun stopSession, createSession, démarrage, changement de mode ou effacement n'est automatique. Une création sans réponse confirmée conserve sa demande idempotente.

## Vérifications

Les 19 tests antérieurs du panneau sont conservés sans modification. Dix tests sont ajoutés dans tests/session-creation-startup.test.mjs : lecture automatique, absence d'écriture, trois états bloquants, absence de doublon, erreur et reprise manuelle, fermeture/changement d'identité, fin de la partie bloquante et création incertaine.

29 tests ciblés réussis localement sur le module exact ; DOM et appels Firebase simulés. Une sonde Chromium isolée, sans réseau Firebase et avec réponses simulées, a reproduit le bouton initialement désactivé puis son activation après lecture. Après correctif, la lecture est automatique et le bouton devient disponible pour la réponse de test « aucune session ». Cela ne teste ni le compte Google réel ni les données ou le réseau de l'utilisateur. Les résultats complets du commit final sont à lire dans GitHub Actions.

## Repartir de zéro

L'utilisateur a autorisé la réinitialisation de la partie en cours. Aucun accès direct à Firebase n'est disponible dans cette connexion ; aucune partie n'a été réinitialisée ici. Procédure depuis son compte organisateur : Stop / Terminer, puis création explicite d'une nouvelle partie. L'ancienne reste dans l'historique ; ne pas supprimer les cartes maîtres, les paramètres, les comptes Auth ou toute la base Firestore.

Ce correctif porte uniquement sur l'interface. Son installation requiert seulement la publication Hosting depuis le nouveau commit. Aucun changement Functions, règles, dépendances, QR ou scores ; l'exception M04 reste inchangée. Les réserves de recette et de dépendances documentées dans RELEASE_SAFETY_2026-10-05.md restent distinctes et ouvertes.
