"use strict";
(async()=>{
 const status=document.getElementById('status'),sid=new URLSearchParams(location.search).get('session');
 if(!sid||!/^[A-Za-z0-9_-]{1,128}$/.test(sid)){status.textContent='Choisissez une session depuis la régie.';return;}
 try{
  const auth=firebase.auth();if(!auth.currentUser)await auth.signInAnonymously();
  firebase.firestore().collection('sessions').doc(sid).collection('public').doc('resultsV3').onSnapshot(snapshot=>{
   if(!snapshot.exists)return;SpyClassicV3.ranking(document.getElementById('ranking'),snapshot.data().ranking);status.textContent='Classement ajusté — égalités conservées. Les points bruts restent visibles.';
  },()=>{status.textContent='Classement indisponible. Vérifiez la connexion.';});
 }catch(_){status.textContent='Connexion au classement impossible.';}
})();
