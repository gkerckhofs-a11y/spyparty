# Pont des anciens QR Apps Script vers Firebase

Cette étape permet de **garder les QR déjà imprimés**, agents comme lieux.

Les anciens QR contiennent une URL `script.google.com/.../exec`. Cette URL ne peut pas être modifiée dans le QR lui-même. En revanche, on peut modifier le code servi par **ce même déploiement Apps Script** pour qu'il envoie immédiatement le navigateur vers Firebase.

## Procédure

1. Ouvre l'ancien projet Apps Script utilisé par les QR actuels.
2. Fais une copie de sécurité de l'ancien `doGet(e)`.
3. Remplace le `doGet(e)` par le contenu de `LEGACY_QR_REDIRECT.gs`.
4. Dans Apps Script : **Déployer > Gérer les déploiements**.
5. Modifie le déploiement Web App déjà existant, choisis **Nouvelle version**, puis déploie.
6. **Ne crée pas un nouveau déploiement** : il faut conserver le même identifiant `/s/.../exec`, puisque c'est celui qui est imprimé dans les QR.

## Test à faire avant de toucher au matériel

Scanne une ancienne carte agent. L'adresse doit d'abord commencer par `script.google.com`, puis basculer vers :

```text
https://spy-party-b48ad.web.app/?t=...
```

Scanne ensuite un ancien QR de lieu. Il doit basculer vers :

```text
https://spy-party-b48ad.web.app/?loc=...
```

Une fois ces deux tests réussis, **aucune réimpression immédiate n'est nécessaire**.
