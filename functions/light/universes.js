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
