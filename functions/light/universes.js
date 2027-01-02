'use strict';
const packs = {
 western: ['HIGH NOON','Votre place en ville','Ouvrir mon identité','#342219',[
 ['La ville semble bien calme.','Trop calme à mon goût.','Toucher son col'],
 ['La frontière est encore loin ?','Pas pour les hommes libres.','Tapoter deux fois la table'],
 ['La chance vous sourit-elle ?','Seulement quand je l’aide.','Croiser les doigts'],
 ['Tout a un prix.','Encore faut-il savoir négocier.','Ajuster sa manche']]],
 mafia: ['COSA NOSTRA','Votre invitation privée','Ouvrir mon invitation','#27141d',[
 ['On joue encore du jazz ici ?','Seulement après minuit.','Toucher son poignet'],
 ['Les affaires reprennent ?','Pour ceux qui savent attendre.','Lisser sa manche'],
 ['La maison est bien tenue.','Elle a ses traditions.','Tapoter une fois son verre ou sa paume'],
 ['Vous connaissez le patron ?','Depuis bien avant ce soir.','Porter la main au cœur']]]
};
exports.invite=(mail,escape)=>{
 const [title,subject,cta,color]=packs[mail.universeId];
 const body='Retrouvez vos alliés parmi les invités. Gardez votre identité secrète et ne montrez votre écran à personne.';
 return {subject:title+' — '+subject,text:[title,mail.name,body,cta,mail.personalUrl].join('\n\n'),
 html:'<div style="background:'+color+';padding:32px;color:#fff4da"><h1>'+title+'</h1><h2>'+escape(mail.name)+'</h2><p>'+body+'</p><a style="color:#ffda8d" href="'+escape(mail.personalUrl)+'">'+cta+'</a></div>'};
};


exports.setup = (input,slots,fail) => {
 const universeId=input.universeId ?? 'spy';
 if(universeId==='spy')return {universeId};
 if(!['western','mafia'].includes(universeId))fail('Univers inconnu.', 'invalid-argument');
 const protocols=Object.fromEntries(slots.map((slot,i)=>{
   const [approachPhrase,confirmationPhrase,gesture]=packs[universeId][4][i];
   return [slot,{approachPhrase,confirmationPhrase,gesture}];
 }));
 return {universeId, protocols};
};
exports.publicTheme = event => ({universeId:event.universeId || 'spy'});

// Available through the organizer callable only. Each exchange stays paired.
// Gestures are drawn independently and need no props.
const library = {
 spy: [
  ['Le courrier est arrivé ?', 'Il manque une enveloppe.', 'Effleurer le lobe de l’oreille gauche.'],
  ['Vous connaissez Vienne ?', 'Seulement ses gares.', 'Lisser le revers imaginaire de sa veste.'],
  ['Vous avez l’heure exacte ?', 'Je retarde de trois minutes.', 'Poser deux doigts sur le poignet droit.'],
  ['La réception est mauvaise ici.', 'Surtout sur les ondes courtes.', 'Toucher brièvement sa tempe droite.'],
  ['Le bureau de change est ouvert ?', 'Uniquement pour les francs suisses.', 'Frotter le pouce contre le majeur.'],
  ['Vous prenez le train de nuit ?', 'Je descends avant la frontière.', 'Croiser les bras un instant.'],
  ['La ligne est occupée ?', 'Le standard ne répond plus.', 'Ramener la main gauche vers le menton.'],
  ['Vous attendez quelqu’un ?', 'Un collègue de Lisbonne.', 'Placer les deux mains derrière le dos.'],
  ['Il reste des places au balcon ?', 'La dernière est réservée.', 'Passer l’index sous le nez.'],
  ['On s’est déjà vus à Berlin ?', 'Vous devez confondre avec Prague.', 'Incliner la tête vers la gauche.'],
  ['Vous avez reçu ma carte ?', 'Le timbre était à l’envers.', 'Tracer un petit cercle dans sa paume.'],
  ['Vous repartez demain ?', 'Si mon passeport est prêt.', 'Tapoter deux fois le dos de la main gauche.'],
  ['Le brouillard se lève.', 'Les pistes sont encore fermées.', 'Effleurer son sourcil droit.'],
  ['Vous lisez la presse étrangère ?', 'Je commence par les petites annonces.', 'Plier puis déplier les doigts de la main droite.'],
  ['Vous faites de la photo ?', 'Je travaille en noir et blanc.', 'Joindre les doigts en triangle.'],
  ['L’hôtel est complet ?', 'La chambre douze est libre.', 'Poser la main droite sur son coude gauche.']
 ],
 western: [
  ['La diligence a du retard ?', 'Elle a perdu une roue au gué.', 'Saluer en touchant le bord d’un chapeau imaginaire.'],
  ['Vous venez du ranch ?', 'Les chevaux y sont encore sellés.', 'Passer les deux pouces à la ceinture imaginaire.'],
  ['Il paraît qu’on a trouvé de l’or.', 'Du sable et deux dents en or.', 'Examiner le creux de sa main.'],
  ['Le shérif est en ville ?', 'Son cheval est là, en tout cas.', 'Épingler une étoile imaginaire sur sa poitrine.'],
  ['Le piano est encore faux ?', 'Le pianiste aussi.', 'Jouer trois notes de piano dans le vide.'],
  ['Vous remontez vers le nord ?', 'Je suis la piste des bisons.', 'Mettre la main en visière au-dessus des yeux.'],
  ['Une petite partie de cartes ?', 'Seulement si vous coupez le jeu.', 'Faire mine de distribuer deux cartes.'],
  ['Le pont tient toujours ?', 'Un cavalier à la fois.', 'Lever un seul index à hauteur de poitrine.'],
  ['Vous avez croisé le troupeau ?', 'J’ai surtout vu la poussière.', 'Épousseter son épaule droite.'],
  ['Le maréchal travaille le dimanche ?', 'Pour les chevaux qui paient comptant.', 'Tapoter deux fois sa cuisse gauche.'],
  ['Le saloon ferme à quelle heure ?', 'Quand le dernier client sait encore marcher.', 'Lever un verre imaginaire.'],
  ['Le puits est à sec ?', 'Il reste de quoi faire un café.', 'Essuyer son front du revers de la main.'],
  ['C’est loin, la prochaine ville ?', 'Deux nuits à la belle étoile.', 'Montrer deux doigts puis refermer le poing.'],
  ['Vous avez vu le prix du bétail ?', 'Je vais finir par élever des poules.', 'Croiser les pouces devant soi.'],
  ['Le télégraphe fonctionne ?', 'Le fil s’arrête au canyon.', 'Tapoter sa paume comme un télégraphiste.'],
  ['Il fait froid dans le désert ?', 'Attendez que le soleil se couche.', 'Remonter un foulard imaginaire sur le cou.']
 ],
 mafia: [
  ['La table du fond est libre ?', 'On attend les cousins.', 'Lisser une cravate imaginaire.'],
  ['Le patron a changé de voiture ?', 'Il a gardé le chauffeur.', 'Ajuster son poignet de chemise gauche.'],
  ['Vous aimez le jazz ?', 'Seulement après le dernier service.', 'Battre deux fois la mesure de l’index.'],
  ['Le port est tranquille ce soir ?', 'Les dockers sont au mariage.', 'Poser la main droite sur le cœur.'],
  ['C’est la recette de la maison ?', 'La grand-mère garde le secret.', 'Joindre les cinq doigts d’une main.'],
  ['Qui règle l’addition ?', 'C’est déjà dans les comptes.', 'Signer une addition imaginaire.'],
  ['Vous connaissez le propriétaire ?', 'Je lui dois une faveur.', 'Passer le pouce sur son annulaire.'],
  ['Le costume vient de Naples ?', 'Les boutons viennent de Londres.', 'Boutonner une veste imaginaire.'],
  ['Le club prend de nouveaux membres ?', 'Sur recommandation uniquement.', 'Poser l’index contre sa joue.'],
  ['Vous avez réservé un taxi ?', 'Une berline noire nous attend.', 'Regarder brièvement par-dessus son épaule gauche.'],
  ['La cave est bien remplie ?', 'Les meilleures bouteilles sont ailleurs.', 'Faire tourner un verre imaginaire.'],
  ['On fête quoi ce soir ?', 'Une vieille dette enfin réglée.', 'Joindre ses paumes un instant.'],
  ['Vous êtes du quartier ?', 'Depuis la première enseigne.', 'Lisser ses cheveux en arrière.'],
  ['La salle privée est ouverte ?', 'Il faut passer par la cuisine.', 'Dessiner un petit carré dans l’air.'],
  ['Le café est pour moi.', 'Alors le dessert est pour la famille.', 'Remuer un café imaginaire.'],
  ['Vous restez pour le spectacle ?', 'J’ai promis de saluer le chanteur.', 'Toucher le col à deux mains.']
 ]
};
exports.catalog = (spyDefaults,slots,fail) => Object.fromEntries(
 Object.entries(library).map(([universeId,rows])=>[universeId,{
   defaults:exports.setup({universeId},slots,fail).protocols || spyDefaults,
   exchanges:rows.map(([approachPhrase,confirmationPhrase])=>({approachPhrase,confirmationPhrase})),
   gestures:rows.map(row=>row[2])
 }])
);
