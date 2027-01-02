'use strict';
(() => {
const A = ['SIS','CIA','KGB','SDECE'];
const COLORS = {SIS:'#E2C46D',CIA:'#7FC6F2',KGB:'#F07872',SDECE:'#A8C993'};
// The same artwork is used on the welcome page, the private badge and the podium.
const crossed = (shape, angle) => [-1,1].map(side =>
  `<g transform="translate(50 50) scale(${side} 1) rotate(${angle})">${shape}</g>`).join('');
const marks = {
 coyotes: `<path fill="#19151b" d="M25 37H75L70 68 50 86 30 68Z"/>
 <path fill="#f3b975" d="M28 37H72L67 56 50 64 33 56Z"/>
 <path d="M31 44L45 48 42 51 35 50ZM69 44L55 48 58 51 65 50Z" fill="#17141a" stroke="none"/>
 <path fill="#c44130" d="M27 50L50 53 73 50 67 67 50 85 33 67Z"/>
 <path fill="#7c2524" stroke="none" d="M31 55L60 60 41 61 63 65 45 67 56 71 50 78Z"/>
 <path fill="#c28a4c" d="M29 32L34 16Q40 12 50 19Q60 12 66 16L71 32Q84 31 88 25Q89 45 50 42Q11 45 12 25Q16 31 29 32Z"/>
 <path fill="#24191b" d="M30 28Q50 34 70 28L72 34Q50 39 28 34Z"/><path stroke="#ffe0a2" fill="none" d="M21 36Q50 44 79 36"/>`,
 desperados: crossed(`<path fill="none" stroke="#ffe3a2" d="M0 -23Q-6 -30 0 -35"/>
 <path fill="#ffc756" stroke="none" d="M0 -45L2 -38 9 -40 4 -35 9 -31 2 -32 0 -26 -2 -32 -9 -31 -4 -35 -9 -40 -2 -38Z"/>
 <rect x="-8" y="-25" width="16" height="62" rx="4" fill="#ba3126"/>
 <path stroke="#ff8260" d="M-4 -21V32"/><path fill="#efd09a" d="M-8 -15H8V-8H-8ZM-8 20H8V27H-8Z"/>`,43),
 dalton: [-1,1].map(side=>`<g transform="translate(50 42) scale(${side} 1) rotate(-31)" stroke-width="1.7">
  <path fill="#f3cb7c" d="M-23 4H-8V10Q-8 17-14 17H-20L-23 14ZM-20 8V13Q-13 18-12 12V8Z" fill-rule="evenodd"/>
  <path fill="none" stroke="#ffe0a2" stroke-width="1.6" d="M-17 8Q-18 11-15 12"/>
  <path fill="#e1ae62" d="M-28 2L-17 5Q-25 11-24 19L-36 23Q-42 19-38 14L-31 6Z"/>
  <path fill="#9d4929" d="M-28 6L-23 7Q-28 13-27 18L-36 20Q-39 17-35 14Z"/>
  <circle cx="-31" cy="14" r="1.6" fill="#ffda88" stroke="none"/>
  <path fill="#e7e6d9" d="M-10 -4H24L26 -7H30V-4H34V3H28V6H-12Z"/>
  <path fill="#778395" stroke="none" d="M-10 0H33V2H-10Z"/>
  <path fill="#efb756" d="M-9 -5H-24L-28 -10H-33L-29 -4V3L-23 8H-10Z"/>
  <rect x="-24" y="-7" width="14" height="14" rx="3" fill="#b5bfca"/>
  <path stroke="#454455" stroke-width="2.3" stroke-linecap="round" d="M-20 -2H-14M-20 3H-14"/>
  <path stroke="#fff9e6" d="M-21 -5H-13"/>
 </g>`).join(''),
 sherifs: Array.from({length:6},(_,i)=>`<g transform="rotate(${i*60} 50 50)"><path fill="#f5c655" d="M37 33L50 9 63 33Z"/><path fill="#bc7332" stroke="none" d="M50 11L61 33H50Z"/><circle cx="50" cy="12" r="4" fill="#fff1a7"/></g>`).join('')+
 `<circle cx="50" cy="50" r="23" fill="#ffe59a"/><circle cx="50" cy="50" r="18" fill="#21373e"/><path fill="#ffda71" stroke="none" d="M50 36L54 46 65 46 56 53 59 64 50 57 41 64 44 53 35 46 46 46Z"/>`,
 cosa: `<path fill="none" stroke="#dfbd78" stroke-width="4" d="M47 48Q62 67 41 85"/>
 <path fill="#85a583" d="M52 72Q55 52 81 53Q77 71 52 72ZM51 67Q27 70 21 51Q45 50 51 67Z"/>
 <path fill="#cd3944" d="M29 36Q21 18 42 21Q54 9 65 24Q82 23 71 42Q68 57 49 58Q31 55 29 36Z"/>
 <path fill="#96203a" d="M28 34Q48 29 61 54Q40 67 28 34ZM71 31Q58 35 53 44L60 54Q76 49 71 31Z"/>
 <path fill="none" stroke="#ffac84" d="M36 29Q54 14 61 32Q50 42 44 31L53 29"/>`,
 camorra: `<circle cx="50" cy="47" r="31" fill="#dc8453"/>
 <path fill="#fff1bc" d="M37 33Q17 28 31 19Q28 9 44 14Q55 7 61 19Q74 20 64 28L53 33 51 46 46 39 47 30Z"/>
 <path fill="#413239" d="M12 64L29 45 37 50 44 38 55 38 69 53 73 50 89 64Z"/>
 <path fill="#ffb059" stroke="none" d="M43 40L55 39 65 54 54 46 56 60 49 45 37 57Z"/>
 <path stroke="#80c2d7" fill="none" stroke-width="4" d="M16 68Q22 64 32 68T50 68T68 68T84 68M24 76Q30 72 39 76T57 76T76 76M39 83H61"/>`,
 triades: `<path fill="#841e23" stroke="#ffd28c" stroke-width="4" d="M50 12L87 73H13Z"/>
 <path fill="#ecb359" d="M21 36L40 38 32 23 51 34 71 24 61 39 78 39 67 49 70 61 58 54 63 68 50 83 37 68 42 54 30 61 33 49Z"/>
 <path fill="#9e2b27" d="M33 42L47 47 43 51ZM67 42L53 47 57 51Z"/>
 <path fill="#ffe5ae" d="M39 61L50 55 61 61 57 69 43 69Z"/>
 <path d="M44 62L47 64M56 62L53 64M40 65Q26 57 21 70M60 65Q74 57 79 70" fill="none"/>`,
 bratva: `<circle fill="#a88a6c" cx="26" cy="31" r="11"/><circle fill="#a88a6c" cx="74" cy="31" r="11"/>
 <path fill="#cfae88" d="M19 54L28 32 41 23H59L72 32 81 54 71 71 50 84 29 71Z"/>
 <path fill="#60453a" stroke="none" d="M22 51L33 32 45 53 37 66 27 62ZM78 51L67 32 55 53 63 66 73 62Z"/>
 <path fill="#ffdfa1" d="M31 42L44 46 40 49 34 48ZM69 42L56 46 60 49 66 48Z"/>
 <path fill="#fff0cb" d="M41 54L50 48 59 54 65 68 50 79 35 68Z"/><path fill="#251e22" d="M41 57H59L55 63 50 66 45 63Z"/><path d="M50 65V69L43 71M50 69L57 71" fill="none"/>`
};
function emblem(id, color){
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" stroke="${color}" stroke-width="3" fill="#16151a"/><circle cx="50" cy="50" r="44" stroke="${color}" stroke-dasharray="1 3" stroke-width="2" fill="none"/><circle cx="50" cy="50" r="41" fill="${color}" fill-opacity=".12"/><g stroke="#19151a" stroke-linejoin="round" stroke-width="2">${marks[id]}</g></svg>`;
}
const worlds={
 spy:{title:'SPY PARTY',noun:'agence',names:A},
 western:{title:'HIGH NOON',noun:'faction',names:['Les Coyotes','Les Desperados','Les Dalton','Les Shérifs'],ids:['coyotes','desperados','dalton','sherifs'],story:'Les portes du saloon se referment. Quatre factions se disputent la ville.'},
 mafia:{title:'COSA NOSTRA',noun:'faction',names:['Cosa Nostra','Camorra','Triades','Bratva'],ids:['cosa','camorra','triades','bratva'],story:'Dans l’arrière-salle du club, quatre organisations se disputent le contrôle de la ville.'}
};
const worldOf=e=>Object.hasOwn(worlds,e?.universeId)?worlds[e.universeId]:worlds.spy;
let world=worlds.spy;
const label=a=>world.names[A.indexOf(a)]||'Non identifié';
function seal(a){
 if(!world.ids)return '/assets/legacy/agency-'+a.toLowerCase()+'-logo.png';
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(emblem(world.ids[A.indexOf(a)],COLORS[a]));
}
function dress(e){
 world=worldOf(e);
 const brand=document.querySelector('.brand');
 if(brand)brand.innerHTML=world.title+(world.ids?'':' <span>// 1964</span>')+'<small>SPECIAL EDITION</small>';
 document.title=world.title+' — Special Edition';
}
function universePicker(){
 return `<label>Univers de la partie<select name="universeId" id="universeId"><option value="spy">Spy Party</option><option value="western">High Noon · Western</option><option value="mafia">Cosa Nostra</option></select></label><div id="factionPreview" class="agencies"></div>`;
}
function previewUniverse(){
 const input=document.querySelector('#universeId');
 if(!input)return;
 const render=()=>{
   const w=worlds[input.value];
   document.querySelector('#factionPreview').innerHTML=w.names.map((name,i)=>{
     const image=w.ids?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(emblem(w.ids[i],COLORS[A[i]])):'/assets/legacy/agency-'+A[i].toLowerCase()+'-logo.png';
     return `<span class="badge"><img width="40" height="40" style="vertical-align:middle" alt="" src="${image}"> ${name}</span>`;
   }).join('');
 };
 input.onchange=render;render();
}
function heroArt(){
 if(!world.ids)return '<div class="hero-art" role="img" aria-label="Illustration d’infiltration Spy Party"></div>';
 return `<div class="panel" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;text-align:center;background:radial-gradient(ellipse,#393026,#111318 75%)">${A.map(a=>`<div><img src="${seal(a)}" style="width:90%;max-width:170px;display:block;margin:0 auto 8px" alt=""><strong>${label(a)}</strong></div>`).join('')}</div>`;
}
const app = document.querySelector('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const named = name => firebase.apps.find(a=>a.name===name) || firebase.initializeApp(firebase.app().options,name);
const playerApp = named('spyPartyLight'), orgApp = named('spyPartyOrganizer');
let auth = playerApp.auth(), database = playerApp.firestore(), fx = playerApp.functions();
let eventId = '', eventInfo = null, dossierData = null, boardData = null, orgData = null, activeTab = 'DOSSIER';
let cleanups = [], routeGeneration = 0, searchText = '';
const call = async (action, extra={}) => (await fx.httpsCallable('lightApi')({action,eventId,...extra})).data;
function notice(message,error=false){ const n=document.querySelector('#notice');n.textContent=message;n.className=error?'error':'';n.style.display='block';clearTimeout(notice.timer);notice.timer=setTimeout(()=>n.style.display='none',7000); }
const errors = {'auth/email-already-in-use':'Cette adresse possède déjà un compte. Connectez-vous ou utilisez « Mot de passe oublié ? ».','auth/invalid-credential':'Adresse ou mot de passe incorrect.','auth/wrong-password':'Adresse ou mot de passe incorrect.','auth/weak-password':'Choisissez un mot de passe d’au moins 6 caractères.','auth/too-many-requests':'Trop de tentatives. Patientez avant de réessayer.','auth/invalid-email':'Adresse e-mail invalide.','auth/operation-not-allowed':'La connexion par e-mail doit être activée par l’organisateur.','auth/network-request-failed':'Connexion interrompue. Vérifiez votre réseau.'};
const errorText = e => errors[e.code] || e.message || 'Transmission interrompue.';
async function busy(button,fn){if(button)button.disabled=true;try{await fn();}catch(e){notice(errorText(e),true);}finally{if(button)button.disabled=false;}}
function bind(id,event,fn){document.getElementById(id)?.addEventListener(event,fn);}
function formData(form){return Object.fromEntries(new FormData(form));}
function button(label,id,cls=''){return `<button id="${id}" class="${cls}">${label}</button>`;}
function badge(a){return `<span class="badge" style="color:${COLORS[a]}">${a}</span>`;}
const clueLabels = {approachPhrase:'PHRASE D’APPROCHE',confirmationPhrase:'RÉPONSE ATTENDUE',gesture:'GESTE DE CONFIRMATION'};
function intro(info){return `<p>${world.story||'Quatre agences ont infiltré cette soirée : le SIS, la CIA, le KGB et le SDECE.'} Vous appartenez à l’une d’elles, mais vous ignorez encore qui sont vos alliés.</p><p>Votre dossier contient votre protocole de reconnaissance : <strong>une phrase, une réponse et un geste.</strong> Glissez votre phrase dans une conversation, observez la réaction… et restez discret.</p><p>Une fois vos premiers contacts établis, échangez vos observations et identifiez vos adversaires. Dans votre grille commune, classez chaque invité selon vos soupçons.</p><p>À la clôture, chaque identité correctement découverte rapporte des points à votre ${world.noun}. <strong>L’équipe qui aura le mieux cartographié le réseau remporte l’opération.</strong></p><aside class="warning"><h3>UN INDICE PAR JOUEUR</h3><p>Votre dossier révèle un seul élément du protocole d’une autre ${world.noun}. Écoutez les conversations, observez les gestes et recoupez vos indices entre alliés. Une phrase seule ne suffit pas à reconnaître un allié.</p><p>Seul un coéquipier peut vous classer dans la grille.</p></aside>`;}
function rules(info){return `<div class="panel rules"><p class="eyebrow">ORDRE DE MISSION</p><h2>Vous êtes attendu sur le terrain.</h2>${intro(info)}<h3>RETROUVEZ VOS ALLIÉS</h3><p>Approchez les invités naturellement. Testez votre phrase. Cherchez la réponse et le geste convenus. Lorsque vous retrouvez un allié, ne manifestez pas votre victoire et ne vous regroupez pas ostensiblement. Un regard trop complice pourrait vous trahir. Échangez discrètement, puis dispersez-vous.</p><h3>CARTOGRAPHIEZ LE RÉSEAU</h3><p>Observez, interrogez, bluffez. Partagez vos conclusions avec vos alliés. Votre ${world.noun} possède une seule grille commune, actualisée pour tous ses membres. Touchez un nom pour lui attribuer une ${world.noun}. Vous pouvez corriger vos hypothèses jusqu’à la clôture.</p><h3>REMETTEZ VOTRE RAPPORT</h3><p>Chaque participant présent correctement identifié rapporte <strong>${info.pointsCorrect} point(s)</strong>. Une erreur ou une personne non identifiée ne rapporte rien. Vous gagnez <strong>${info.pointsComplete} point(s)</strong> supplémentaires pour chaque ${world.noun} adverse entièrement identifiée, sans intrus. Seules les ${world.noun}s comptant au moins un présent peuvent donner ce bonus.</p><p>En cas d’égalité, le nombre d’équipes adverses entièrement identifiées vous départage. Si l’égalité subsiste, vous partagez le classement.</p><p class="warning"><strong>Retrouvez vos alliés. Identifiez vos adversaires. Ne vous faites pas repérer.</strong><br>Votre téléphone soutient l’opération. L’essentiel se joue entre vous.</p></div>`;}
function accountForm(mode='login'){
 const signup=mode==='signup';
 const choice=eventInfo?.registrationOpen && eventInfo.status!=='TERMINÉ' ? `<div class="tabs" style="position:static" role="group" aria-label="Choisir mon accès"><button type="button" ${signup?'class="active" aria-pressed="true"':'id="switchAccount" aria-pressed="false"'}>Nouveau joueur</button><button type="button" ${!signup?'class="active" aria-pressed="true"':'id="switchAccount" aria-pressed="false"'}>Déjà inscrit ?</button></div>`:'';
 return `${choice}<form id="accountForm"><h2>${mode==='signup'?'Première inscription':'Retrouvez votre dossier'}</h2>${mode==='signup'?'<div class="split"><div><label for="firstName">Prénom</label><input id="firstName" name="firstName" autocomplete="given-name" maxlength="60" required></div><div><label for="lastName">Nom</label><input id="lastName" name="lastName" autocomplete="family-name" maxlength="60" required></div></div>':''}<label for="email">Adresse e-mail</label><input id="email" type="email" name="email" autocomplete="email" maxlength="254" required><label for="password">Mot de passe${mode==='signup'?' de votre choix':''}</label><input id="password" type="password" name="password" autocomplete="${mode==='signup'?'new-password':'current-password'}" minlength="6" required>${mode==='signup'?'<p class="small muted">6 caractères minimum, sans règle de composition supplémentaire. Vérifiez votre adresse avant de continuer. Aucun lien de confirmation à ouvrir.</p>':''}<div class="actions"><button type="submit" class="primary">${mode==='signup'?'CONFIRMER MON INSCRIPTION':'OUVRIR MON DOSSIER EXISTANT'}</button></div></form><div class="actions">${button('Mot de passe oublié ?','forgot','quiet')}</div><div id="resetArea" hidden><form id="resetForm"><label for="resetEmail">Adresse de votre compte</label><input id="resetEmail" type="email" required autocomplete="email"><div class="actions"><button class="primary">ENVOYER LE LIEN DE RÉINITIALISATION</button></div><p class="muted small">Vous recevrez un lien pour choisir un nouveau mot de passe. Votre ${world.noun} et votre rôle restent inchangés.</p></form></div>`;
}
function wireAccount(mode,onSuccess){
 bind('switchAccount','click',()=>{document.querySelector('#accountArea').innerHTML=accountForm(mode==='signup'?'login':'signup');wireAccount(mode==='signup'?'login':'signup',onSuccess);});
 bind('forgot','click',()=>{document.querySelector('#resetArea').hidden=false;document.querySelector('#resetEmail').value=document.querySelector('#email').value;document.querySelector('#resetEmail').focus();});
 bind('resetForm','submit',e=>{e.preventDefault();busy(e.submitter,async()=>{try{await auth.sendPasswordResetEmail(document.querySelector('#resetEmail').value.trim());}catch(err){if(err.code!=='auth/user-not-found')throw err;}notice('Si un compte correspond à cette adresse, un e-mail de réinitialisation vous sera envoyé.');});});
 bind('accountForm','submit',e=>{e.preventDefault();const fields=formData(e.target);busy(e.submitter,async()=>{
   if(mode==='signup'){
     const credential=await auth.createUserWithEmailAndPassword(fields.email,fields.password);
     await credential.user.updateProfile({displayName:`${fields.firstName} ${fields.lastName}`});
   } else await auth.signInWithEmailAndPassword(fields.email,fields.password);
   await onSuccess(mode,fields);
 });});
}
function enrolForm(){return `<form id="enrolForm"><h2>Confirmez votre inscription</h2><p class="muted">Compte : ${esc(auth.currentUser.email)}</p><label for="firstName">Prénom</label><input id="firstName" name="firstName" required maxlength="60" autocomplete="given-name"><label for="lastName">Nom</label><input id="lastName" name="lastName" required maxlength="60" autocomplete="family-name"><div class="actions"><button class="primary">CONFIRMER MON INSCRIPTION</button>${button('Changer de compte','logout','quiet')}</div></form>`;}
function hasReceipt(save=false){
 try{
   const key='spy-light:registered:'+eventId+':'+auth.currentUser.uid;
   if(save){localStorage.setItem(key,'1');localStorage.setItem('spy-light:returning:'+eventId,'1');}
   return localStorage.getItem(key)==='1';
 }catch{return false;}
}
const requiresCode=e=>e.code==='functions/failed-precondition' && e.message==='Code de la régie requis.';
async function enrol(fields){
 try{await call('register',{participant:{firstName:fields.firstName,lastName:fields.lastName,email:auth.currentUser.email}});}
 catch(e){if(!requiresCode(e))throw e;return claimScreen();}
 hasReceipt(true);notice('Inscription enregistrée. Vous pouvez accéder à votre dossier ici.');if(location.hash===`#dossier/${eventId}`)await playerDossier();else location.hash=`dossier/${eventId}`;}
async function landing(){
 const generation=routeGeneration;
 const snap=await database.doc(`lightEvents/${eventId}/public/info`).get();if(generation!==routeGeneration||location.hash.startsWith('#classement/'))return;if(!snap.exists)throw Error('Événement introuvable.');eventInfo=snap.data();dress(eventInfo);
 app.innerHTML=`<section class="hero"><div><p class="eyebrow">${esc(eventInfo.company || 'OPÉRATION CLANDESTINE')} ${eventInfo.date?'// '+esc(eventInfo.date):''}</p><h1>Retrouvez vos alliés.<br><em>Identifiez vos adversaires.</em></h1><p>${esc(eventInfo.name)}</p><div class="agencies">${world.ids?"":A.map(badge).join("")}</div><p>Un mot. Une réponse. Un geste.<br><strong>Ne vous faites pas repérer.</strong></p></div>${heroArt()}</section><div class="split"><section class="panel rules"><p class="eyebrow">VOTRE MISSION</p><h2>Entrez dans le jeu.</h2>${intro(eventInfo)}</section><section class="panel">${eventInfo.logoUrl?`<img class="client-logo" src="${esc(eventInfo.logoUrl)}" alt="${esc(eventInfo.company)}">`:''}<p class="eyebrow">ACCÈS JOUEUR</p><div id="accountArea"></div></section></div>`;
 const area=document.querySelector('#accountArea');
 const open=eventInfo.registrationOpen && eventInfo.status!=='TERMINÉ';
 if(auth.currentUser){
   const user=auth.currentUser;
   let existing=hasReceipt();
   if(open && !existing){
     area.innerHTML='<p role="status">Vérification de votre inscription…</p>';
     try{await call('dossier');existing=true;}
     catch(e){if(requiresCode(e))return claimScreen();if(e.message!=='Vous n’êtes pas inscrit à cet événement.')existing=null;}
     if(!area.isConnected || auth.currentUser!==user)return;
     if(existing)hasReceipt(true);
   }
   const link=`<a class="button primary" style="text-align:center;max-width:100%" href="/light/#dossier/${eventId}">OUVRIR MON DOSSIER EXISTANT</a>`;
   if(existing || !open){
     area.innerHTML=`<h2>Déjà inscrit ?</h2><p>Compte connecté · ${esc(user.email)}</p><div class="actions">${link}${button('Changer de compte','logout','quiet')}</div>`;
   }else if(existing===false){
     area.innerHTML=enrolForm();
   }else{
     area.innerHTML=`<h2>Déjà inscrit ?</h2>${link}<details><summary style="cursor:pointer;padding:18px 0">Première inscription ?</summary>${enrolForm()}</details>`;
   }
   bind('enrolForm','submit',e=>{e.preventDefault();busy(e.submitter,()=>enrol(formData(e.target)));});
   bind('logout','click',()=>busy(null,async()=>{await auth.signOut();await landing();}));
 }else{let initial=open?'signup':'login';try{if(localStorage.getItem('spy-light:returning:'+eventId)==='1')initial='login';}catch{}
 area.innerHTML=accountForm(initial);wireAccount(initial,async(mode,fields)=>{if(mode==='signup')await enrol(fields);else await landing();});}
 if(!eventInfo.registrationOpen||eventInfo.status==='TERMINÉ')area.insertAdjacentHTML('afterbegin','<p class="warning">Les inscriptions sont fermées. Les dossiers existants restent accessibles.</p>');
 const old=eventInfo.pointsCorrect, bonus=eventInfo.pointsComplete;
 cleanups.push(database.doc(`lightEvents/${eventId}/public/info`).onSnapshot(s=>{if(s.exists&&(s.data().pointsCorrect!==old||s.data().pointsComplete!==bonus)){eventInfo=s.data();notice('Les consignes de l’opération ont changé. Actualisez l’accueil pour les consulter.');}}));
}
function claimScreen(){
 cleanups.forEach(f=>f());cleanups=[];
 app.innerHTML=`<section class="panel narrow"><h2>Votre dossier est déjà préparé</h2><p>Votre organisateur a réservé un dossier pour ${esc(auth.currentUser.email)}. Demandez-lui votre code personnel. Aucun e-mail à ouvrir.</p><form id="claimForm"><label>Code de la régie<input name="code" maxlength="12" minlength="12" required autocomplete="off" autocapitalize="characters"></label><button class="primary">OUVRIR MON DOSSIER</button></form>${button('Changer de compte','logout','quiet')}</section>`;
 bind('claimForm','submit',e=>{e.preventDefault();busy(e.submitter,async()=>{
  await call('dossier',{claimCode:formData(e.target).code});hasReceipt(true);
  if(location.hash===`#dossier/${eventId}`)await playerDossier();else location.hash=`dossier/${eventId}`;
 });});
 bind('logout','click',()=>busy(null,async()=>{await auth.signOut();if(location.hash===`#event/${eventId}`)await route();else location.hash=`event/${eventId}`;}));
}
async function playerDossier(){
 cleanups.forEach(f=>f());cleanups=[];boardData=null;
 if(!auth.currentUser){app.innerHTML=`<section class="panel narrow"><p class="eyebrow">ACCÈS CONFIDENTIEL</p><div id="accountArea">${accountForm('login')}</div></section>`;wireAccount('login',async(mode,fields)=>{if(mode==='signup')await enrol(fields);else await playerDossier();});return;}
 const generation=routeGeneration;let received;
 try{received=await call('dossier');}catch(e){if(generation!==routeGeneration)return;if(requiresCode(e))return claimScreen();throw e;}
 if(generation!==routeGeneration||location.hash.startsWith('#classement/'))return;dossierData=received;hasReceipt(true);eventInfo=dossierData.event;dress(eventInfo);
 if(dossierData.sealed){app.innerHTML=`<section class="panel narrow"><p class="eyebrow">DOSSIER CLASSIFIÉ</p><h1>Patience…</h1><p>${esc(dossierData.name)}, votre identité vous sera révélée le <strong>${esc(new Date(eventInfo.revealAt).toLocaleString('fr-BE'))}</strong>.</p><p class="muted">Le Centre ouvrira automatiquement votre dossier à l’heure prévue.</p>${button('ACTUALISER','refreshDossier')}</section>`;bind('refreshDossier','click',()=>busy(null,playerDossier));const timer=setTimeout(()=>busy(null,playerDossier),Math.min(Math.max(eventInfo.revealAt-Date.now()+1000,1000),60000));cleanups.push(()=>clearTimeout(timer));return;}
 document.documentElement.style.setProperty('--accent','#cbd2d9');
 app.innerHTML=`<p class="eyebrow">${esc(eventInfo.name)} // <span id="gameStatus">${esc(eventInfo.status)}</span></p><div class="agent-heading"><img class="agency-logo" src="${seal(dossierData.agencyId)}" alt="${label(dossierData.agencyId)}"><div><p class="eyebrow">${world.ids?'':'AGENT '}${label(dossierData.agencyId)}</p><h2>${esc(dossierData.name)}</h2></div></div><nav class="tabs" aria-label="Navigation du dossier">${['DOSSIER','RÉSEAU','RÈGLES'].map(t=>`<button data-tab="${t}" class="${t===activeTab?'active':''}">${t}</button>`).join('')}</nav><section id="tabContent"></section><div class="actions">${button('ACTUALISER MON DOSSIER','refreshDossier','quiet')}${button('Déconnexion','logout','quiet')}</div>`;
 document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{activeTab=b.dataset.tab;document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));renderTab();});
 bind('refreshDossier','click',()=>busy(null,playerDossier));bind('logout','click',()=>busy(null,async()=>{await auth.signOut();location.hash=`event/${eventId}`;}));renderTab();
 if(dossierData.present){cleanups.push(database.doc(`lightEvents/${eventId}/boards/${dossierData.agencyId}`).onSnapshot(s=>{if(!s.exists)return;boardData=s.data();eventInfo=boardData.event;document.querySelector('#gameStatus')?.replaceChildren(document.createTextNode(eventInfo.status));if(activeTab==='RÉSEAU'){if(document.querySelector('#columns')){renderColumns();const message=document.querySelector('#networkMessage');if(message)message.textContent=`Votre grille est commune à toute votre ${world.noun}. Touchez un nom pour le classer. Seul un coéquipier peut vous classer.`+(eventInfo.status!=='EN JEU'?' La grille est verrouillée.':'');}else renderNetwork();}},()=>{boardData=null;notice('La grille n’est plus accessible. Actualisez votre dossier pour vérifier votre présence.',true);}));}
 const protocolRevision=received.event.protocolRevision||0, status=eventInfo.status, rosterRevision=eventInfo.rosterRevision, revealAt=eventInfo.revealAt;
 cleanups.push(database.doc(`lightEvents/${eventId}/public/info`).onSnapshot(s=>{if(!s.exists)return;eventInfo=s.data();if(protocolRevision<(eventInfo.protocolRevision||0))notice("Les consignes ont changé. Relisez votre protocole et votre indice.");if(protocolRevision<(eventInfo.protocolRevision||0)||rosterRevision!==eventInfo.rosterRevision||revealAt!==eventInfo.revealAt||(status!==eventInfo.status&&eventInfo.status!=='TERMINÉ')){busy(null,playerDossier);return;}if(status!==eventInfo.status&&eventInfo.status==='TERMINÉ'){notice('Opération terminée. Les grilles sont verrouillées.');if(activeTab==='DOSSIER'||(activeTab==='RÉSEAU'&&!dossierData.present))renderTab();}}));
}
function waitingForLaunch(){
 return eventInfo.status !== 'EN JEU' && eventInfo.status !== 'TERMINÉ';
}
function renderTab(){const target=document.querySelector('#tabContent');if(!target)return;if(activeTab==='RÉSEAU'){renderNetwork();return;}if(activeTab==='RÈGLES'){target.innerHTML=rules(eventInfo);return;}
 const d=dossierData,p=d.protocol;
 target.innerHTML=`${waitingForLaunch()?'<section class="panel" role="status"><h2>Votre dossier est ouvert !</h2><p>Votre inscription est confirmée. Vous pouvez lire vos instructions secrètes dès maintenant.</p><p><strong>En attente du lancement de la partie</strong><br>L’organisateur donnera le signal. Vous n’avez rien à faire pour le moment.</p><p class="muted">Gardez votre identité secrète, même auprès de vos proches…</p></section>':eventInfo.status==='EN JEU'&&!d.present?'<p class="warning">Votre présence n’est pas encore confirmée. Signalez-vous à l’organisateur pour accéder à la grille.</p>':''}${eventInfo.status==='TERMINÉ'?`<a class="button primary" href="/light/#results/${eventId}">DÉCOUVRIR LE CLASSEMENT</a>`:''}<article class="panel"><p class="eyebrow">DOSSIER CONFIDENTIEL // ${label(d.agencyId)}</p><h2>Votre protocole</h2><div class="protocol"><span class="muted">PHRASE D’APPROCHE</span><strong>${esc(p.approachPhrase)}</strong></div><div class="protocol"><span class="muted">RÉPONSE ATTENDUE</span><strong>${esc(p.confirmationPhrase)}</strong></div><div class="protocol"><span class="muted">GESTE DE CONFIRMATION</span><strong>${esc(p.gesture)}</strong></div><p class="warning">Ne montrez pas votre écran. Retrouvez vos alliés discrètement : les autres ${world.noun}s vous observent.</p></article>${d.clue?`<article class="panel"><p class="eyebrow">RENSEIGNEMENT INTERCEPTÉ</p><h2>Indice adverse · ${label(d.clue.agencyId)}</h2><div class="protocol"><span class="muted">${clueLabels[d.clue.kind]}</span><strong>${esc(d.clue.value)}</strong></div><p>Repérez qui utilise ce signal. Confiez votre découverte à un allié et comparez vos observations avant de classer un suspect.</p></article>`:''}`;
}
function renderNetwork(){const target=document.querySelector('#tabContent');if(!target)return;
 if(!dossierData.present && waitingForLaunch()){target.innerHTML='<p role="status">En attente du lancement de la partie. Votre inscription est confirmée. Aucune action nécessaire pour le moment.</p>';return;}
 if(!dossierData.present && eventInfo.status==='TERMINÉ'){target.innerHTML='<p>Opération terminée.</p>';return;}
 if(!dossierData.present){target.innerHTML='<p class="warning">Signalez votre présence à l’organisateur pour accéder à votre réseau.</p>';return;}
 if(!boardData){target.innerHTML='<p class="loading">Réception de la grille commune…</p>';return;}
 target.innerHTML=`<h2>Cartographiez le réseau.</h2><p class="muted" id="networkMessage">Votre grille est commune à toute votre ${world.noun}. Touchez un nom pour le classer. Seul un coéquipier peut vous classer. ${eventInfo.status!=='EN JEU'?'La grille est verrouillée.':''}</p><label for="searchPeople">Retrouver un invité</label><input class="search" id="searchPeople" type="search" value="${esc(searchText)}" placeholder="Prénom ou nom"><div id="columns"></div>`;
 bind('searchPeople','input',e=>{searchText=e.target.value;renderColumns();});renderColumns();
}
function canAssign(id){
 return eventInfo.status==='EN JEU' && dossierData.present && !!dossierData.participantId &&
   id!==dossierData.participantId && boardData.roster.some(p=>p.id===id);
}
function renderColumns(){const el=document.querySelector('#columns');if(!el)return;const editable=eventInfo.status==='EN JEU';const roster=boardData.roster.filter(p=>p.name.toLocaleLowerCase('fr').includes(searchText.toLocaleLowerCase('fr'))).sort((a,b)=>a.name.localeCompare(b.name,'fr'));
 el.innerHTML=`<div class="board">${[null,...A].map(a=>{const people=roster.filter(p=>(boardData.assignments[p.id]||null)===a);return `<section class="column" data-agency="${a||''}" style="--column:var(--accent)"><h3>${a?label(a):'NON IDENTIFIÉS'} · ${people.length}</h3>${people.map(p=>`<button class="person" data-person="${p.id}" draggable="${canAssign(p.id)}" ${!canAssign(p.id)?'disabled':''}>${esc(p.name)}${p.id===dossierData.participantId?' · Vous':''}</button>`).join('')}${!people.length?'<p class="empty">Aucun dossier</p>':''}</section>`;}).join('')}</div>`;
 el.querySelectorAll('[data-person]').forEach(b=>{if(b.disabled)return;b.onclick=()=>choosePerson(b.dataset.person);b.ondragstart=e=>e.dataTransfer.setData('text/plain',b.dataset.person);});
 el.querySelectorAll('[data-agency]').forEach(col=>{col.ondragover=e=>{if(editable){e.preventDefault();col.classList.add('over');}};col.ondragleave=()=>col.classList.remove('over');col.ondrop=e=>{e.preventDefault();col.classList.remove('over');const participantId=e.dataTransfer.getData('text/plain');if(canAssign(participantId))busy(null,()=>call('assign',{participantId,agencyId:col.dataset.agency||null}));};});
}
function modal(content){document.querySelector('dialog')?.remove();const dialog=document.createElement('dialog');dialog.innerHTML=content;document.body.append(dialog);dialog.showModal();dialog.addEventListener('close',()=>dialog.remove());return dialog;}
function choosePerson(id){if(!canAssign(id))return;const p=boardData.roster.find(p=>p.id===id);if(!p)return;const dialog=modal(`<p class="eyebrow">AFFECTER À</p><h2>${esc(p.name)}</h2><div class="choice-grid">${A.map(a=>`<button data-choice="${a}" style="color:var(--text)">${label(a)}</button>`).join('')}<button data-choice="">NON IDENTIFIÉ</button><button id="cancelChoice">ANNULER</button></div>`);dialog.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>busy(b,async()=>{await call('assign',{participantId:id,agencyId:b.dataset.choice||null});dialog.close();}));bind('cancelChoice','click',()=>dialog.close());}
function protocolEditor(form,event={}){
 if(!form)return;
 const box=form.querySelector('#protocols'),body=box.querySelector('[data-body]');
 // During a rolling deployment, never offer edits to a server that ignores them.
 const shortcut=document.querySelector('#openProtocols');
 function available(ok){
   box.hidden=!ok;
   if(shortcut)shortcut.style.display=ok?'':'none';
 }
 if(event.id)available(!!event.protocols);
 else{
   available(false);
   call('capabilities').then(c=>available(c?.protocolEditor===true))
     .catch(()=>notice('Bibliothèque indisponible. Actualisez la régie pour réessayer.',true));
 }
 const picker=form.elements.universeId;
 const fields=Object.keys(clueLabels);
 const drafts=new Map();
 let catalog,loading=false;
 const selected=()=>picker?.value||event.universeId||'spy';
 const clone=v=>JSON.parse(JSON.stringify(v));
 const norm=v=>v.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 const shuffle=values=>{
   const copy=values.slice();
   for(let i=copy.length-1;i>0;i--){
     const j=Math.floor(Math.random()*(i+1));
     [copy[i],copy[j]]=[copy[j],copy[i]];
   }
   return copy;
 };
 function current(){
   const id=selected();
   if(!drafts.has(id))drafts.set(id,{rows:clone(event.protocols||catalog[id].defaults),dirty:false});
   return drafts.get(id);
 }
 const message=()=>box.querySelector('[data-message]');
 function validate(){
   const groups=new Map();
   for(const input of body.querySelectorAll('input')){
     const key=norm(input.value);
     if(!groups.has(key))groups.set(key,[]);
     groups.get(key).push(input);
   }
   let error='';
   for(const input of body.querySelectorAll('input')){
     const key=norm(input.value),prev=groups.get(key).find(other=>other!==input)?.dataset.team;
     const problem=!key?'Complétez ce signal.':prev?'Signal déjà utilisé par '+prev+'.':'';
     input.setCustomValidity(problem);
     input.setAttribute('aria-invalid',String(!!problem));
     if(problem&&!error)error=input.dataset.team+' · '+problem;

   }
   message().textContent=error||(current().dirty?'Modifications à enregistrer pour cette partie.':'');
   message().style.color=error?'#ffab97':'var(--accent)';
 }
 function render(){
   const id=selected(),w=worlds[id],pool=catalog[id],draft=current();
   const rows=draft.rows;
   body.innerHTML=`<div class="actions">
     <button type="button" class="primary" data-draw>TIRER 4 PROTOCOLES</button>
     <button type="button" data-reset>RÉTABLIR LES VALEURS PAR DÉFAUT</button>
     <button type="button" data-undo ${draft.undo?'':'disabled'}>ANNULER LE REMPLACEMENT</button>
    </div><p role="status" data-message></p><div class="split" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))">${A.map((a,i)=>{
      const p=rows[a],name=w.names[i];
      const logo=w.ids?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(emblem(w.ids[i],COLORS[a])):'/assets/legacy/agency-'+a.toLowerCase()+'-logo.png';
      return `<section class="panel" style="min-width:0;border-top:3px solid ${COLORS[a]}" data-team="${a}">
       <h3 style="margin-top:0;color:${COLORS[a]}"><img width="44" height="44" style="vertical-align:middle" alt="" src="${logo}"> ${name}</h3>
       <label>Dialogue de la bibliothèque<select data-exchange><option value="">Choisir une phrase et sa réponse</option>${pool.exchanges.map((pair,n)=>`<option value="${n}">${esc(pair.approachPhrase)} — ${esc(pair.confirmationPhrase)}</option>`).join('')}</select></label>
       ${fields.map(field=>`${field==='gesture'?`<label>Geste de la bibliothèque<select data-gesture><option value="">Choisir un geste</option>${pool.gestures.map((g,n)=>`<option value="${n}">${esc(g)}</option>`).join('')}</select></label>`:''}
       <label>${clueLabels[field]}<input data-signal="${field}" data-team="${name}" required maxlength="160" autocomplete="off" value="${esc(p[field])}"></label>`).join('')}
      </section>`;
    }).join('')}</div>`;
   for(const section of body.querySelectorAll('section[data-team]')){
     const p=rows[section.dataset.team];
     const apply=values=>{
       for(const [field,value] of Object.entries(values)){
         section.querySelector('[data-signal="'+field+'"]').value=value;p[field]=value;
       }
       draft.dirty=true;validate();
     };
     section.querySelectorAll('input').forEach(input=>input.oninput=()=>{
       p[input.dataset.signal]=input.value;draft.dirty=true;validate();
     });
     section.querySelector('[data-exchange]').onchange=function(){
       if(this.value!=='')apply(pool.exchanges[Number(this.value)]);this.value='';
     };
     section.querySelector('[data-gesture]').onchange=function(){
       if(this.value!=='')apply({gesture:pool.gestures[Number(this.value)]});this.value='';
     };
   }
   function replace(next){
     draft.undo={rows:clone(draft.rows),dirty:draft.dirty};
     draft.rows=next;draft.dirty=true;render();
   }
   body.querySelector('[data-reset]').onclick=()=>replace(clone(pool.defaults));
   body.querySelector('[data-draw]').onclick=()=>{
     const pairs=shuffle(pool.exchanges),gestures=shuffle(pool.gestures);
     replace(Object.fromEntries(A.map((a,i)=>[a,{...pairs[i],gesture:gestures[i]}])));
   };
   body.querySelector('[data-undo]').onclick=()=>{
     if(draft.undo){Object.assign(draft,draft.undo);delete draft.undo;render();}
   };
   validate();
 }
 async function load(){
   if(loading||catalog||!box.open)return;
   loading=true;body.textContent='Ouverture de la bibliothèque…';
   try{
     catalog=await call('protocolLibrary');
     if(form.isConnected)render();
   }catch(e){
     catalog=null;
     body.innerHTML='<p>Bibliothèque indisponible. Les protocoles existants sont conservés.</p><button type="button">RÉESSAYER</button>';
     body.querySelector('button').onclick=load;
     notice(errorText(e),true);
   }finally{loading=false;}
 }
 box.ontoggle=load;
 if(picker)picker.addEventListener('change',()=>{if(catalog)render();});
 form.addEventListener('invalid',ev=>{if(box.contains(ev.target))box.open=true;},true);
 form.readProtocols=()=>{
   if(!catalog||!current().dirty)return {};
   return {protocols:current().rows,protocolRevision:event.protocolRevision||0};
 };
}
function settingsForm(e={}){const localTime=e.revealAt?new Date(e.revealAt-new Date(e.revealAt).getTimezoneOffset()*60000).toISOString().slice(0,16):'';return `<form id="settingsForm">${e.id?"":universePicker()}<div class="split"><div><label>Nom de la partie<input name="name" value="${esc(e.name)}" required maxlength="100"></label><label>Entreprise<input name="company" value="${esc(e.company)}" maxlength="120"></label><label>Date<input name="date" type="date" value="${esc(e.date)}"></label><div class="split"><label>Début prévu<input name="startTime" type="time" value="${esc(e.startTime)}"></label><label>Clôture prévue (indicative)<input name="endTime" type="time" value="${esc(e.endTime)}"></label></div><label>Maximum de participants<input name="maxParticipants" type="number" min="1" max="500" value="${e.maxParticipants||200}" required></label><label>Logo client (URL HTTPS, facultatif)<input name="logoUrl" type="url" value="${esc(e.logoUrl)}"></label></div><div><label>Dossier scellé jusqu’au (vide = immédiat)<input name="revealAt" type="datetime-local" value="${localTime}"></label><p class="small muted">Heure locale de votre appareil. Le dossier et l’indice individuel restent scellés jusque-là.</p><label>Points par bonne identification<input type="number" name="pointsCorrect" min="0" max="100" value="${e.pointsCorrect??1}"></label><label>Bonus équipe adverse complète, sans intrus<input type="number" name="pointsComplete" min="0" max="100" value="${e.pointsComplete??3}"></label></div></div>
 <details id="protocols" style="margin-top:24px;border-top:1px solid var(--line);padding-top:18px">
 <summary style="cursor:pointer;font-weight:bold;color:var(--accent)">Protocoles de reconnaissance</summary>
 <p>Tirez quatre dialogues et quatre gestes, choisissez-les dans la bibliothèque ou écrivez les vôtres. Chaque réponse accompagne sa phrase. Tous les champs sont modifiables.</p>
 <p class="muted">Ces choix s’appliquent uniquement à cette partie. Après enregistrement, les indices et les dossiers déjà ouverts se mettent à jour. Les protocoles sont figés au lancement.</p>
 <div data-body></div></details><div class="actions"><button class="primary">${e.id?'ENREGISTRER LA CONFIGURATION':'CRÉER L’OPÉRATION'}</button></div></form>`;}
function parseSettings(form){const s={...formData(form),...form.readProtocols()};s.revealAt=s.revealAt?new Date(s.revealAt).getTime():0;return s;}
async function orgHome(){
 if(!auth.currentUser||(await auth.currentUser.getIdTokenResult()).claims.organizer!==true){app.innerHTML=`<section class="panel narrow"><p class="eyebrow">RÉGIE // ACCÈS RESTREINT</p><h1>Le Centre.</h1><p>Connectez-vous avec votre compte organisateur Spy Party.</p><div class="actions">${button('CONNEXION GOOGLE','google','primary')}</div></section>`;bind('google','click',e=>busy(e.target,async()=>{await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());await orgHome();}));return;}
 if(eventId){await orgEvent();return;}
 const events=await call('list');app.innerHTML=`<p class="eyebrow">RÉGIE // SPY PARTY SPECIAL EDITION</p><h1>Vos opérations.</h1><div class="actions">${button('NOUVELLE PARTIE','newEvent','primary')}</div><section id="newSettings" hidden class="panel">${settingsForm()}</section>${events.map(e=>`<article class="panel event-card"><div><small>${worldOf(e).title}</small><h3>${esc(e.name)}</h3><span class="status">${esc(e.status)}</span> <span class="muted">${esc(e.company)} · ${esc(e.date)}</span></div><a class="button" href="#org/${e.id}">OUVRIR LA RÉGIE</a></article>`).join('')||'<p class="muted">Aucune opération Light pour le moment.</p>'}`;previewUniverse();protocolEditor(document.querySelector('#settingsForm'));bind('newEvent','click',()=>document.querySelector('#newSettings').hidden=false);bind('settingsForm','submit',e=>{e.preventDefault();busy(e.submitter,async()=>{const result=await call('create',{settings:parseSettings(e.target)});location.hash=`org/${result.id}`;});});
}
async function orgEvent(){
 orgData=await call('inspect');dress(orgData);const e=orgData,ps=e.participants,present=ps.filter(p=>p.present),closed=e.status==='TERMINÉ',started=['EN JEU','TERMINÉ'].includes(e.status);
 app.innerHTML=`<a href="#org">Toutes les opérations</a><p class="eyebrow" style="margin-top:24px">RÉGIE CONFIDENTIELLE // ${esc(e.status)}</p><h1 style="font-size:48px">${esc(e.name)}</h1><div class="stats"><div class="stat"><strong>${ps.length}</strong>inscrits</div><div class="stat"><strong>${present.length}</strong>présents</div><div class="stat"><strong>${ps.length-present.length}</strong>absents</div></div><div class="agencies">${A.map(a=>`<span class="badge" style="color:${COLORS[a]}">${label(a)} : ${present.filter(p=>p.agencyId===a).length} présents / ${ps.filter(p=>p.agencyId===a).length}</span>`).join('')}</div><section class="panel"><h2>Conduire l’opération</h2><label>Lien d’inscription<input id="registrationLink" readonly value="${esc(e.registrationUrl)}"></label><div class="actions">${button('COPIER LE LIEN','copyRegistration')}${!closed?button(e.registrationOpen?'FERMER LES INSCRIPTIONS':'OUVRIR LES INSCRIPTIONS','toggleRegistration'):''}${!started?button('PROTOCOLES DE RECONNAISSANCE','openProtocols'):''}${!started?button('MARQUER PRÊT','ready'):''}${!started?button('LANCER LA PARTIE','start','primary'):''}${!closed?button('CLÔTURER L’OPÉRATION','close','danger'):''}${closed&&!e.revealed?button('DÉCLASSIFIER LES IDENTITÉS','reveal','primary'):''}<a class="button" target="_blank" rel="noopener" href="/light/#results/${e.id}">ÉCRAN PROJETABLE</a>${button('ACTUALISER','refreshOrg','quiet')}</div><p class="small muted">La clôture fige les présences et les scores. La déclassification révèle les équipes réelles après le classement.</p></section><section class="panel"><h2>Participants</h2><p class="muted">Pendant la partie, retirez les absents avec « Retirer ». Ils sortent des quatre grilles et du score, sans effacer leur historique. Tout ajout en cours de partie apparaît immédiatement parmi les présents.</p><input id="orgSearch" class="search" type="search" placeholder="Rechercher un nom ou un e-mail" aria-label="Rechercher un participant"><div class="table-wrap" id="participantsTable"></div>${!closed?`<details><summary>AJOUTER UN PARTICIPANT MANUELLEMENT</summary><form id="manualForm"><div class="split"><label>Prénom<input name="firstName" required maxlength="60"></label><label>Nom<input name="lastName" required maxlength="60"></label></div><label>E-mail<input name="email" type="email" required></label>${!started?'<label class="check"><input name="present" type="checkbox" checked>Présent</label>':''}<p class="small muted">Le participant choisira son mot de passe. Si un code lui est demandé, utilisez « Code personnel » sur sa ligne. Ne saisissez pas de mot de passe à sa place.</p><div class="actions"><button class="primary">AJOUTER ET ENVOYER LE DOSSIER</button></div></form></details>`:''}</section><section class="panel"><h2>Grilles confidentielles</h2><label>Consulter la grille<select id="inspectAgency">${A.map(a=>`<option value="${a}">${label(a)}</option>`).join('')}</select></label><div id="inspectBoard" class="table-wrap"></div></section>${!started?`<details class="panel"><summary>CONFIGURATION DE L’ÉVÉNEMENT</summary>${settingsForm(e)}</details>`:''}`;
 protocolEditor(document.querySelector('#settingsForm'),e);
 bind('openProtocols','click',()=>{
   const box=document.querySelector('#protocols');
   box.parentElement.closest('details').open=true;box.open=true;
   box.scrollIntoView?.({block:'start'});
 });
 renderParticipants('');bind('orgSearch','input',ev=>renderParticipants(ev.target.value));bind('refreshOrg','click',ev=>busy(ev.target,orgEvent));
 bind('copyRegistration','click',ev=>busy(ev.target,async()=>{await navigator.clipboard.writeText(e.registrationUrl);notice('Lien copié.');}));
 bind('toggleRegistration','click',ev=>orgAction(ev.target,'registration',{open:!e.registrationOpen}));
 for(const action of ['ready','start','close','reveal'])bind(action,'click',ev=>{if(action==='close'&&!confirm('Clôturer définitivement l’opération ? Les grilles, les présences et les scores seront figés.'))return;if(action==='reveal'&&!confirm('Révéler publiquement les véritables équipes ?'))return;orgAction(ev.target,action);});
 bind('manualForm','submit',ev=>{ev.preventDefault();const p=formData(ev.target);p.present=ev.target.elements.present?.checked??true;orgAction(ev.submitter,'add',{participant:p});});
 bind('settingsForm','submit',ev=>{ev.preventDefault();orgAction(ev.submitter,'configure',{settings:parseSettings(ev.target)});});
 bind('inspectAgency','change',renderInspect);renderInspect();
}
async function orgAction(button,action,data={}){await busy(button,async()=>{await call(action,data);await orgEvent();if(action==='configure')notice('Configuration enregistrée.');});}
function renderParticipants(search){const e=orgData,started=['EN JEU','TERMINÉ'].includes(e.status),closed=e.status==='TERMINÉ';const ps=e.participants.filter(p=>`${p.firstName} ${p.lastName} ${p.email}`.toLowerCase().includes(search.toLowerCase()));document.querySelector('#participantsTable').innerHTML=`<table><thead><tr><th>Participant</th><th>Équipe réelle</th><th>E-mail</th><th>Dernière connexion</th><th>Présence / actions</th></tr></thead><tbody>${ps.map(p=>`<tr><td><strong>${esc(p.firstName+' '+p.lastName)}</strong><br><span class="muted">${esc(p.email)}</span></td><td style="color:${COLORS[p.agencyId]}">${label(p.agencyId)}</td><td>${esc(p.emailStatus)}<br><button data-resend="${p.id}">RENVOYER</button></td><td>${p.lastConnection?esc(new Date(p.lastConnection).toLocaleString('fr-BE')):'Jamais'}</td><td>${p.present?'PRÉSENT':'ABSENT'}<div class="actions">${!closed?`<button data-presence="${p.id}" class="${p.present?'danger':''}">${p.present?'RETIRER':'MARQUER PRÉSENT'}</button>`:''}<button data-link="${p.id}">LIEN DU DOSSIER</button>${p.needsClaim&&!closed?`<button data-claim="${p.id}">CODE PERSONNEL</button>`:''}${!started?`<button data-edit="${p.id}">MODIFIER</button>`:''}</div></td></tr>`).join('')}</tbody></table>`;
 document.querySelectorAll('[data-claim]').forEach(b=>b.onclick=()=>busy(b,async()=>{
  const p=e.participants.find(p=>p.id===b.dataset.claim);
  const {code}=await call('issueClaim',{participantId:p.id});
  const popup=modal(`<h2>${esc(p.firstName+' '+p.lastName)}</h2><p>Vérifiez son identité et remettez ce code en personne. Il expire dans 15 minutes et remplace tout code précédent.</p><h2>${esc(code)}</h2><button id="closeClaim">FERMER</button>`);
  bind('closeClaim','click',()=>popup.close());
 }));
 document.querySelectorAll('[data-presence]').forEach(b=>b.onclick=()=>{const p=e.participants.find(p=>p.id===b.dataset.presence);orgAction(b,'presence',{participantId:p.id,present:!p.present});});document.querySelectorAll('[data-resend]').forEach(b=>b.onclick=()=>orgAction(b,'resend',{participantId:b.dataset.resend}));document.querySelectorAll('[data-link]').forEach(b=>b.onclick=()=>busy(b,async()=>{const result=await call('personalLink',{participantId:b.dataset.link});await navigator.clipboard.writeText(result.url);notice('Lien du dossier copié. Connexion personnelle requise.');}));document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>editParticipant(b.dataset.edit));
}
function editParticipant(id){const p=orgData.participants.find(p=>p.id===id);const dialog=modal(`<h2>Identité du participant</h2><form id="editForm"><label>Prénom<input name="firstName" value="${esc(p.firstName)}" required maxlength="60"></label><label>Nom<input name="lastName" value="${esc(p.lastName)}" required maxlength="60"></label><label>E-mail<input name="email" type="email" value="${esc(p.email)}" required></label><p class="small muted">Votre équipe reste inchangée. Une nouvelle adresse doit être confirmée par son titulaire.</p><div class="actions"><button class="primary">ENREGISTRER</button><button type="button" id="cancelEdit">ANNULER</button></div></form>`);bind('cancelEdit','click',()=>dialog.close());bind('editForm','submit',ev=>{ev.preventDefault();busy(ev.submitter,async()=>{await call('edit',{participantId:id,participant:formData(ev.target)});dialog.close();await orgEvent();if(action==='configure')notice('Configuration enregistrée.');});});}
function renderInspect(){const a=document.querySelector('#inspectAgency').value;document.querySelector('#inspectBoard').innerHTML=`<table><thead><tr><th>Participant présent</th><th>Hypothèse ${label(a)}</th><th>Équipe réelle</th></tr></thead><tbody>${orgData.participants.filter(p=>p.present).map(p=>`<tr><td>${esc(p.firstName+' '+p.lastName)}</td><td>${label(orgData.boards[a][p.id])}</td><td>${label(p.agencyId)}</td></tr>`).join('')}</tbody></table>`;}
function renderResults(r){
 if(r?.closed)dress(r);
 if(!r?.closed){app.innerHTML='<section class="narrow"><p class="eyebrow">ÉCRAN DE CLASSEMENT</p><h1>Le silence précède la vérité.</h1><p>L’opération est en cours. Le classement sera transmis après la clôture.</p></section>';return;}
 const winners=r.rankings.filter(x=>x.rank===1).map(x=>x.agencyId);const top=r.rankings[0].points;
 const logo=a=>`<img alt="" src="${seal(a)}">`;
 app.innerHTML=`<style>
.final-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:20px;align-items:stretch}
.final-hero{text-align:center;border:1px solid #e2c46d80;padding:clamp(18px,3vw,48px) 12px;border-radius:12px;background:radial-gradient(ellipse at 50% 35%,var(--glow),transparent 70%),repeating-radial-gradient(circle at center,transparent 0 42px,#ffffff08 43px 44px),#10161e;display:flex;flex-direction:column;justify-content:center;align-items:center}
.final-hero h1{font-size:clamp(30px,4.2vw,68px);letter-spacing:-.03em;line-height:1.04;margin:10px 0;color:#ffe7a2;overflow-wrap:anywhere}
.final-hero p{margin:0;font:700 13px/1.5 monospace;letter-spacing:2px;color:#ffe7a2}
.final-hero strong{font:700 clamp(18px,2vw,32px) monospace}
.final-seals{display:flex;justify-content:center;gap:6px;max-width:100%;margin:12px auto 4px}
.final-seals img{width:min(var(--size),160px);min-width:0;object-fit:contain;filter:drop-shadow(0 6px 12px #0008)}
.final-list{display:grid;gap:10px}
.final-list .result-row{border:1px solid var(--tint);border-left:4px solid var(--ink);border-radius:8px;grid-template-columns:auto auto 1fr auto;gap:clamp(7px,1vw,18px);padding:14px clamp(8px,1vw,18px);font-size:clamp(20px,2.4vw,36px);line-height:1.1;background:linear-gradient(105deg,var(--tint),#111720);color:var(--ink)}
.final-list .winner{box-shadow:inset 0 0 0 1px #ffe7a277}
.final-list img{width:clamp(32px,5vw,68px);height:auto}
.final-list small{font:12px/1.4 Arial,sans-serif;color:#d0d6df;margin-top:4px}
.final-list b{text-align:right;color:#fff;font-variant-numeric:tabular-nums}
.final-list i{font:700 .72em monospace}
.final-list .meter{height:4px;background:#ffffff19;border-radius:6px;margin-top:8px;overflow:hidden}
.final-list .meter div{height:100%;background:var(--ink)}
#realRoster .panel{border-top:3px solid var(--team)}
@media(min-width:900px){.final-grid{grid-template-columns:2fr 3fr}.final-list small{font-size:clamp(14px,1.1vw,19px)}}
@media(max-width:500px){.final-grid{gap:12px}.final-list{gap:7px}.final-list .result-row{padding:10px 7px}.final-list small{font-size:11px}.final-hero h1{font-size:28px}.final-seals img{max-width:78px}}
</style>
<p class="eyebrow">OPÉRATION TERMINÉE · ${esc(r.name)}</p>
<div class="final-grid">
<section class="final-hero" style="--glow:${winners.length===1?COLORS[winners[0]]:'#e2c46d'}38">
<p>★ &nbsp; ${winners.length>1?'VICTOIRE PARTAGÉE':'ÉQUIPE VICTORIEUSE'} &nbsp; ★</p>
<div class="final-seals" style="--size:${Math.min(32,64/winners.length)}vw">${winners.map(logo).join('')}</div>
<h1>${winners.map(label).join(' &amp; ')}</h1><strong>${top} POINT${top>1?'S':''}</strong>
</section>
<section class="final-list" aria-label="Classement des équipes">${r.rankings.map(row=>`<div class="result-row ${row.rank===1?'winner':''}" style="--ink:${COLORS[row.agencyId]};--tint:${COLORS[row.agencyId]}2b"><i>#${row.rank}</i>${logo(row.agencyId)}<div>${label(row.agencyId)}<small>${row.correct} identifié${row.correct>1?'s':''} · ${row.complete} réseau${row.complete>1?'x':''} complet${row.complete>1?'s':''}</small><div class="meter"><div style="width:${top?100*row.points/top:0}%"></div></div></div><b>${row.points}<small>PTS</small></b></div>`).join('')}</section></div>${r.revealed?`<section class="declassified"><p class="eyebrow">DOSSIERS DÉCLASSIFIÉS</p><div class="actions">${button('RÉVÉLER LA COMPOSITION DES ÉQUIPES','showRoster')}</div><div id="realRoster" hidden class="split">${A.map(a=>`<section class="panel" style="--team:${COLORS[a]}"><h3 style="color:${COLORS[a]}">${label(a)}</h3>${r.roster.filter(p=>p.agencyId===a).map(p=>`<p>${esc(p.name)}</p>`).join('')}</section>`).join('')}</div></section>`:'<p class="muted">Le Centre doit encore autoriser la déclassification des identités.</p>'}`;
bind('showRoster','click',()=>document.querySelector('#realRoster').hidden=false);
}
let stopFinal=null;
function followFinal(gen,mode,id){
 const projector=mode==='results';
 let showing=projector;
 if(projector)document.body.classList.add('projector');
 stopFinal=database.doc(`lightEvents/${id}/public/results`).onSnapshot(s=>{
   if(gen!==routeGeneration)return;
   const result=s.data();
   if(!showing&&!result?.closed){if(mode==='classement')renderResults(result);return;}
   const wasClosed=showing;
   if(!showing){
     showing=true;
     cleanups.forEach(f=>f());cleanups=[];
     document.querySelector('dialog')?.remove();
     document.querySelector('#notice').style.display='none';
     history.replaceState(null,'','#classement/'+encodeURIComponent(id));
     window.scrollTo(0,0);
   }
   renderResults(result);
   if(!projector && result?.revealed){
     document.querySelector('#realRoster').hidden=false;
     document.querySelector('#showRoster').hidden=true;
     if(wasClosed)document.querySelector('.final-grid + .declassified')?.scrollIntoView?.();
   }
 },()=>{if(gen===routeGeneration)notice('Classement indisponible. Actualisez la page pour réessayer.',true);});
}
async function route(){dress();stopFinal?.();stopFinal=null;const gen=++routeGeneration;cleanups.forEach(f=>f());cleanups=[];boardData=null;document.documentElement.style.setProperty('--accent','#e2c46d');document.body.classList.remove('projector');app.innerHTML='<p class="loading">Connexion au Centre…</p>';
 const path=location.pathname.match(/^\/event\/([^/]+)\/?$/);let [mode,id]=location.hash.slice(1).split('/');if(!mode&&path){mode='event';id=path[1];}mode=mode||'home';eventId=id||'';
 const selected=mode==='org'?orgApp:playerApp;auth=selected.auth();auth.languageCode='fr';database=selected.firestore();fx=selected.functions();
 await new Promise(resolve=>{const off=auth.onAuthStateChanged(()=>{off();resolve();});});if(gen!==routeGeneration)return;
 if(id&&['event','dossier','results','classement'].includes(mode))followFinal(gen,mode,id);
 try{if(mode==='org')await orgHome();else if(mode==='event')await landing();else if(mode==='dossier')await playerDossier();else if(mode==='results'||mode==='classement'){return;}else app.innerHTML=`<section class="hero"><div><p class="eyebrow">SPECIAL EDITION</p><h1>Retrouvez vos alliés.<br><em>Ne vous faites pas repérer.</em></h1><p>Votre invitation contient le lien de votre opération. Ouvrez-le pour rejoindre la soirée ou retrouver votre dossier.</p><a class="button quiet" href="#org">ACCÈS ORGANISATEUR</a></div><div class="hero-art" role="img" aria-label="Illustration Spy Party"></div></section>`;}catch(e){if(gen!==routeGeneration||location.hash.startsWith('#classement/'))return;app.innerHTML=`<section class="panel narrow"><p class="eyebrow">TRANSMISSION INTERROMPUE</p><h2>Le Centre n’a pas ouvert ce dossier.</h2><p>${esc(errorText(e))}</p><div class="actions"><a class="button primary" href="/light/#event/${esc(eventId)}">RETOUR À L’ACCUEIL</a>${button('RÉESSAYER','retry')}</div></section>`;bind('retry','click',()=>busy(null,route));}
}
window.addEventListener('hashchange',route);route();
})();
