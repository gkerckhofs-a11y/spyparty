'use strict';
const packs = {
 western: ['HIGH NOON','Votre place en ville','Ouvrir mon identité','#342219',[
 ['La ville semble bien calme.','Trop calme à mon goût.','Toucher son col'],
 ['La frontière est encore loin ?','Pas pour les hommes libres.','Tapoter deux fois la table'],
 ['La chance vous sourit-elle ?','Seulement quand je l’aide.','Croiser les doigts'],
 ['Tout a un prix.','Encore faut-il savoir négocier.','Ajuster sa manche']]],
 mafia: ['OMERTÀ','Votre invitation privée','Ouvrir mon invitation','#27141d',[
 ['On joue encore du jazz ici ?','Seulement après minuit.','Toucher son poignet'],
 ['Les affaires reprennent ?','Pour ceux qui savent attendre.','Lisser sa manche'],
 ['La maison est bien tenue.','Elle a ses traditions.','Tapoter une fois son verre ou sa paume'],
 ['Vous connaissez le patron ?','Depuis bien avant ce soir.','Porter la main au cœur']]]
};
exports.protocols=(id,slots)=>Object.fromEntries(slots.map((slot,i)=>{
 const [approachPhrase,confirmationPhrase,gesture]=packs[id][4][i];
 return [slot,{approachPhrase,confirmationPhrase,gesture}];
}));
exports.invite=(mail,escape)=>{
 const [title,subject,cta,color]=packs[mail.universeId];
 const body='Retrouvez vos alliés parmi les invités. Gardez votre identité secrète et ne montrez votre écran à personne.';
 return {subject:title+' — '+subject,text:[title,mail.name,body,cta,mail.personalUrl].join('\n\n'),
 html:'<div style="background:'+color+';padding:32px;color:#fff4da"><h1>'+title+'</h1><h2>'+escape(mail.name)+'</h2><p>'+body+'</p><a style="color:#ffda8d" href="'+escape(mail.personalUrl)+'">'+cta+'</a></div>'};
};

const west = {
 marshals:packs.western[4][0], outlaws:packs.western[4][1],
 railroad:['Le train est à l’heure ?','Ça dépend de votre montre.','Toucher le poignet gauche'],
 ranchers:['Vous attendez la pluie ?','Les pâturages en ont besoin.','Poser la main sur la hanche'],
 gamblers:packs.western[4][2],
 prospectors:['La rivière est profonde ?','Juste assez pour garder ses secrets.','Frotter le pouce contre l’index'],
 bounty:['Vous avez vu les affiches ?','Les portraits sont peu flatteurs.','Effleurer son menton'],
 moonshiners:['Vous restez après la fermeture ?','C’est là que la soirée commence.','Toucher son oreille droite']
};
exports.selectWest=(ids,slots,fail)=>{
 if(!Array.isArray(ids)||ids.length!==4||new Set(ids).size!==4||
    ids.some(id=>typeof id!=='string'||!Object.hasOwn(west,id)))fail('Choisissez quatre factions distinctes.', 'invalid-argument');
 return {westernFactions:[...ids],protocols:Object.fromEntries(ids.map((id,i)=>{
   const [approachPhrase,confirmationPhrase,gesture]=west[id];
   return [slots[i],{approachPhrase,confirmationPhrase,gesture}];
 }))};
};

const families = {
 bellavita:packs.mafia[4][0], moretti:packs.mafia[4][1],
 valenti:packs.mafia[4][2], damaro:packs.mafia[4][3],
 ferraro:['Les ateliers tournent encore ?','Même le dimanche.','Fermer doucement le poing gauche.'],
 lombardi:['Vous avez lu le journal ?','Il manque la meilleure page.','Effleurer sa tempe.'],
 rinaldi:['On vous raccompagne ?','Je préfère les petites rues.','Joindre les pouces.'],
 vitale:['Le spectacle vous plaît ?','J’attends le dernier acte.','Poser la main sur le cœur.']
};
exports.selectFamilies=(ids,slots,fail)=>{
 if(!Array.isArray(ids)||ids.length!==4||new Set(ids).size!==4||
    ids.some(id=>typeof id!=='string'||!Object.hasOwn(families,id)))fail('Choisissez quatre familles distinctes.', 'invalid-argument');
 return {mafiaFamilies:[...ids],protocols:Object.fromEntries(ids.map((id,i)=>{
   const [approachPhrase,confirmationPhrase,gesture]=families[id];
   return [slots[i],{approachPhrase,confirmationPhrase,gesture}];
 }))};
};
