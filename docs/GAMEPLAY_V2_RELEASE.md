# Spy Party — préparation de la version de remplacement

Date de la demande : 5 octobre 2026. Branche de travail : `feature/gameplay-v2-release`, issue du bloc M08/M09 validé dans la PR25. Aucun déploiement n'est effectué par cette branche ni par ses contrôles.

## Changements demandés et choix de mise en œuvre

### Info collectée

Un champ dédié dans le dossier du joueur permet de transmettre une phrase de reconnaissance ou sa réponse pour une autre agence. Comparaison de la phrase complète, sans tenir compte des accents, majuscules, ponctuation et espaces superflus, puis tolérance de petites fautes par distance d'édition avec transposition adjacente. Pas de sous-chaîne ni d'indicateur révélant la proximité d'une mauvaise réponse.

**Valeurs proposées, modifiables lors de la création : 50 points retirés, correspondance minimale de 90 %.** Ce sont des valeurs de départ de conception, pas des montants prescrits par l'utilisateur. Pénalité réglable de 1 à 1000 ; correspondance de 85 à 100 %. La configuration est figée pour la session.

Une phrase donnée ne peut compromettre sa propre agence. Chaque phrase d'approche et chaque phrase de réponse ne retire des points qu'une fois à l'agence concernée pendant cette partie, quel que soit le nombre de personnes qui la rapportent. Cela évite de répéter la même information pour vider un score. Retrait plafonné au score disponible, sans score négatif et sans transfert vers le rapporteur. Si le score est nul, le signalement ne consomme pas la possibilité de compromettre ultérieurement la phrase. Délai de 20 secondes entre les tentatives d'un joueur. Une réponse réseau perdue peut donc demander d'attendre avant de retenter ; elle ne crée pas de deuxième débit.

Les phrases de référence sont conservées dans la configuration privée de la session. Les règles restreignent le document maître `agencies` à l'organisateur, puisque les joueurs disposent déjà de leur seul protocole sur leur fiche privée. Les événements et reçus ne contiennent pas le texte reçu ou attendu. Aucun nouveau gain personnel ou d'agence n'est attribué au rapporteur. Le cumul `protocolPenalties` explique les retraits sans réécrire les composantes historiques du score.

### Course Express

Deux lieux distincts sont attribués à chaque personnage à la création, parmi les lieux actifs et nommés autorisés par le catalogue. Exemple de libellé : Valise diplomatique. Le choix est aléatoire par session et personnage, mais stable pour les relectures, la reconnexion et les reprises. Une carte non préparée qui rejoint plus tard reçoit aussi ses deux lieux propres.

L'écran indique les noms des deux points et coche les points validés. Ils peuvent être visités dans l'ordre choisi par le joueur ; tout autre QR est refusé pour cette mission. Le compte à rebours, la gestion des pauses, l'interdiction des doublons et le reçu du gain au prorata restent en place. Aucun changement de la mission ou des points déjà validés d'une session existante.

### Checkmate par lettres

La finale remplace les quatre anciens champs par un seul mot de passe à reconstituer. Chaque personnage reçoit une lettre et une position propres ; la lettre est révélée et notifiée seulement à la clôture de son dossier personnel. Les lettres et la clé d'attribution ne sont pas dans les documents publics.

**Interprétation retenue pour la jouabilité :** le dossier est clos lorsque toutes les missions personnelles ont été traitées (réussies, échouées ou abandonnées), avec Family Reunion réussie obligatoirement. Une lettre n'exige donc pas de réussir à nouveau une mission chronométrée déjà échouée. Cette règle est expliquée dans l'interface. Il s'agit d'un mot de passe de lettres, pas nécessairement d'un mot du dictionnaire.

Les joueurs réunissent leurs lettres dans l'ordre des positions indiquées. Les positions des personnes non inscrites ou parties sont ignorées. Les lettres déjà données ne changent pas ; les retardataires obtiennent une nouvelle position et doivent clore leur dossier avant la finale. L'effectif est revérifié dans la transaction de soumission. Si l'effectif a changé, le formulaire demande d'actualiser les positions, plutôt que d'échouer silencieusement avec une ancienne composition.

Les opérations collectives existantes gardent leur rôle : Flash Transmission doit être terminée (ou échouée/désactivée) avant d'envoyer Checkmate. Le nouveau mot de passe ne désactive jamais les missions personnelles. La récompense finale d'agence est celle configurée pour M12 au moment de la création, enregistrée une seule fois avec un reçu. Une arrivée après une finale déjà récompensée ne réouvre pas la récompense et ne la retire pas.

## Compatibilité et activation

Les trois changements sont associés au champ `gameplayRules.version = 2` d'une NOUVELLE session EXPLICIT_V1. Le formulaire propose leur activation et les deux paramètres de phrases ; les anciennes parties conservent leurs anciens modes. Une fois un jeu créé, on ne bascule pas ses règles au milieu de la soirée. Les demandes idempotentes de création tiennent compte des nouveaux paramètres.

L'exception M04 est conservée : **Eyes Only sans prorata**. Ses deux postes et son télégramme ne sont pas modifiés.

## Paquets encore nécessaires avant remplacement

1. Bloc nouvelles mécaniques : module serveur, création et admission tardive, interface joueur/organisateur, protection des phrases. Vérification de la suite existante et des trois parcours liés dans une même passe.
2. Bloc contacts et robustesse : terminer les gains M01/M07, reprises des demandes annulées, cas d'agence isolée, appels simultanés, effet des départs/récupérations et du nouveau prélèvement sur les scores. Réexaminer les transferts Infiltration et l'absence de double récompense collective.
3. Bloc accès et intégration : permissions inter-agences et index, région des Functions et charge, essais sur émulateurs avec les vraies règles et un parcours navigateur. Vérifier les aides/règles et les mentions de l'ancienne finale. Éviter que des anciens helpers réécrivent les durées ou les dossiers clôturés.
4. Candidat de remplacement : installation des dépendances et build, inventaire précis des Functions à publier, procédure de sauvegarde/retour arrière, staging puis recette sur quelques téléphones et QR imprimés. Une réussite de tests simulés seule n'autorise pas à appeler le candidat prêt pour une soirée.

## Procédure de bascule à préparer, pas encore exécutée

Ne pas lancer un `firebase deploy` général improvisé sur une partie active. Identifier le commit actuellement déployé et sauvegarder les paramètres nécessaires dans un emplacement privé autorisé ; ce travail n'a pas été fait dans cette passe. Arrêter explicitement l'ancienne partie, conserver son historique, déployer le backend, les règles/index et le client compatibles, puis créer une nouvelle partie avec les bons QR. Tester inscription, récupération de carte, scan, contacts, Info collectée, finale et Stop avant l'ouverture au public.

En cas d'échec du candidat avant ouverture : republier la version précédente identifiée, avec ses règles et son client, puis choisir une nouvelle session historique. Ne pas réutiliser une session V2 sous un ancien moteur comme une migration inversée implicite. Une restauration de fichiers ne restaure pas les changements de données intervenus après bascule : les éventuels exports/restaurations demandent une procédure et un accord distincts.

## Limites suivies

Les montants de phrases et la définition de clôture de dossier sont des choix explicités ci-dessus. La souplesse de reconnaissance n'est pas une compréhension sémantique : une paraphrase importante peut être refusée. Les QR restent copiables et la transmission d'une phrase connue ne prouve pas une présence physique.

La configuration et les noms de lieux sont figés à la création ; un lieu rendu matériellement inaccessible en cours de soirée demande une intervention organisateur contrôlée, pas une réattribution silencieuse. Les anciennes permissions `agencyMissions` et plusieurs anciens chemins de normalisation restent des points de revue du candidat final. Les chiffres et limites des tests effectivement exécutés seront inscrits dans la PR, sans additionner plusieurs fois la même suite.

Références de service consultées pour cette mise en œuvre : documentation officielle Firebase « Transactions and batched writes » (https://firebase.google.com/docs/firestore/manage-data/transactions), « Cloud Firestore triggers » (https://firebase.google.com/docs/functions/firestore-events), Node.js « Crypto » (https://nodejs.org/api/crypto.html), consultées le 5 octobre 2026. Elles décrivent les API et ne constituent pas la recette de cette application.
