"use strict";
const C = require("./event-rules-core");
const P = require("./participation");
const A = C.AGENCIES;
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);

/** Game-only virtual points. New sessions opt into version 2; existing sessions
 * are neither migrated nor rewritten. This service never deploys/provisions. */
function createEventRules({db,Timestamp,HttpsError}) {
  const fail=(code,message)=>{throw new HttpsError(code,message);};
  function id(value){if(typeof value!=="string"||!value||value.length>128||value!==value.trim()||value.includes("/")||[".",".."].includes(value))fail("invalid-argument","Identité de partie invalide.");return value;}
  function numeric(value){if(typeof value!=="number"||!Number.isFinite(value)||value<0||value>Number.MAX_SAFE_INTEGER)fail("failed-precondition","Score incohérent. Aucun total réinitialisé.");return value;}
  function version(session){
    if(!Object.hasOwn(session,"eventRulesVersion"))return false;
    if(session.eventRulesVersion!==2||session.participationMode!=="EXPLICIT_V1"||session.participationSchemaVersion!==1)fail("failed-precondition","Version des règles non reconnue.");
    return true;
  }
  async function prepareCreation(data,protocols,personalIds,finalPoints){
    let cfg;try{cfg=C.options(data.eventRules);}catch(_){fail("invalid-argument","Paramètres des nouvelles règles invalides.");}
    if(!cfg)return null;
    if(data.participationMode!=="EXPLICIT_V1"||!data.newSessionRequest)fail("invalid-argument","Les nouvelles règles exigent une nouvelle session à inscriptions souples.");
    numeric(finalPoints);
    const all=await db.collection("locations").get();let locations;
    try{locations=C.catalogue(all.docs.filter(d=>d.data().enabled!==false).map(d=>({id:d.id,name:d.data().name})));}catch(_){fail("failed-precondition","Préparez au moins deux lieux actifs avec leurs noms avant de créer la partie.");}
    const stored={};
    for(const agency of A){
      const p=protocols[agency]||{},approachPhrase=p.approachPhrase,confirmationPhrase=p.confirmationPhrase;
      if([approachPhrase,confirmationPhrase].some(v=>typeof v!=="string"||v.length>256||C.normalize(v).length<4)||C.normalize(approachPhrase)===C.normalize(confirmationPhrase))fail("failed-precondition","Chaque agence doit posséder deux phrases de reconnaissance distinctes.");
      stored[agency]={approachPhrase,confirmationPhrase};
    }
    if(!Array.isArray(personalIds)||!personalIds.length)fail("failed-precondition","Parcours personnel vide.");
    return {session:{eventRulesVersion:2,eventRules:cfg},privateRules:{schemaVersion:2,settings:cfg,locations,protocols:stored,personalIds:[...personalIds],finalPoints}};
  }
  async function read(tx,request,statuses){
    if(!request.auth?.uid)fail("unauthenticated","Authentification requise.");
    const sessionId=id(request.data?.sessionId),playerId=id(request.data?.playerId),ref=db.collection("sessions").doc(sessionId);
    const playerRef=ref.collection("players").doc(playerId);
    const [ss,ps,runtime,rulesSnap]=await Promise.all([tx.get(ref),tx.get(playerRef),tx.get(db.collection("runtime").doc("active")),tx.get(ref.collection("privateEventState").doc("rules"))]);
    if(!ss.exists||!runtime.exists||runtime.data().sessionId!==sessionId)fail("failed-precondition","Cette partie n'est plus active.");
    const session=ss.data();if(!version(session))return {enabled:false};
    if(!statuses.includes(session.status))fail("failed-precondition","Cette action n'est pas disponible pendant une pause ou après la fin de la partie.");
    if(!ps.exists||ps.data().uid!==request.auth.uid)fail("permission-denied","Ce terminal n'est plus autorisé pour cette fiche.");
    const player=ps.data();
    try{if(P.participationStatus(player)!=="ACTIVE")throw new Error("inactive");}catch(_){fail("failed-precondition","Ce personnage ne participe plus à la partie.");}
    if(!A.includes(player.agencyId)||!rulesSnap.exists||rulesSnap.data().schemaVersion!==2)fail("failed-precondition","Configuration des nouvelles règles indisponible.");
    const rules=rulesSnap.data();
    try{C.options(rules.settings);C.catalogue(rules.locations);}catch(_){fail("failed-precondition","Configuration des nouvelles règles incohérente.");}
    return {enabled:true,sessionId,playerId,ref,playerRef,session,player,rules};
  }
  function assigned(player,rules){
    if(Object.hasOwn(player,"courseTargets")){
      if(!C.checkPair(player.courseTargets,rules.locations))fail("failed-precondition","Affectation Course Express incohérente. Contactez l'organisateur ; les lieux ne sont pas retirés au sort.");
      return {targets:player.courseTargets,fresh:false};
    }
    if((player.missions?.M13?.scannedLocations||[]).length)fail("failed-precondition","Course déjà entamée sans affectation. Intervention organisateur requise.");
    return {targets:C.pair(rules.locations),fresh:true};
  }
  async function ensureCourse(request){
    return db.runTransaction(async tx=>{
      const c=await read(tx,request,["READY","RUNNING"]);if(!c.enabled)return c;
      const allocation=assigned(c.player,c.rules);
      if(allocation.fresh)tx.update(c.playerRef,{courseTargets:allocation.targets,eventRulesVersion:2});
      return {enabled:true,targets:allocation.targets};
    });
  }
  function closed(player,rules){
    return Array.isArray(rules.personalIds)&&rules.personalIds.length>0&&rules.personalIds.every(m=>["COMPLETE","FAILED","ABANDONED","DISABLED"].includes(player.missions?.[m]?.status));
  }
  async function letterContext(tx,c){
    const stateRef=c.ref.collection("privateEventState").doc(`FINAL-${c.player.agencyId}`);
    const [ss,roster]=await Promise.all([tx.get(stateRef),tx.get(c.ref.collection("players").where("agencyId","==",c.player.agencyId))]);
    const active=[];
    try{for(const d of roster.docs){const p=d.data();const s=P.participationStatus(p);if(s==="UNINITIALIZED")throw new Error("invalid roster");if(s==="ACTIVE")active.push({...p,id:d.id});}}catch(_){fail("failed-precondition","Effectif d'agence incohérent.");}
    if(!active.length||!active.some(p=>p.id===c.playerId))fail("failed-precondition","Aucun effectif actif pour cette agence.");
    let state;
    try{state=C.reconcileLetters(ss.exists?ss.data():null,active.map(p=>p.id));}catch(_){fail("failed-precondition","Dossier des lettres incohérent. Aucun mot de passe régénéré.");}
    const changed=!ss.exists||!same(state.assignments,ss.data().assignments);
    const completed=active.filter(p=>closed(p,c.rules)).length;
    return {stateRef,state,changed,active,completed,allClosed:completed===active.length,ownClosed:closed(c.player,c.rules)};
  }
  async function getState(request){
    return db.runTransaction(async tx=>{
      const c=await read(tx,request,["READY","RUNNING","PAUSED","FINISHED"]);if(!c.enabled)return {ok:true,enabled:false};
      const editable=["READY","RUNNING"].includes(c.session.status);
      let allocation=null;
      if(c.player.courseTargets)allocation=assigned(c.player,c.rules);
      else if(editable)allocation=assigned(c.player,c.rules);
      // First roster snapshot is taken only after top departure. Paused/finished
      // views do not generate/reassign letters. Resume or explicit refresh repairs.
      let letter=null;
      if(c.session.status==="RUNNING")letter=await letterContext(tx,c);
      else if(c.session.status!=="READY"){
        const s=await tx.get(c.ref.collection("privateEventState").doc(`FINAL-${c.player.agencyId}`));
        if(s.exists)letter={state:s.data(),ownClosed:closed(c.player,c.rules),completed:null,active:[],allClosed:false,changed:false};
      }
      if(editable&&allocation?.fresh)tx.update(c.playerRef,{courseTargets:allocation.targets,eventRulesVersion:2});
      if(letter?.changed)tx.set(letter.stateRef,letter.state);
      const positions=letter?.state.assignments[c.playerId]||[];
      const fragments=letter?.ownClosed?positions.map(i=>({position:i+1,letter:letter.state.password[i]})).sort((a,b)=>a.position-b.position):[];
      return {ok:true,enabled:true,sessionId:c.sessionId,playerId:c.playerId,sessionStatus:c.session.status,
        phrasePenalty:c.rules.settings.phrasePenalty,phraseTolerance:c.rules.settings.phraseTolerance,
        courseTargets:allocation?.targets||[],
        final:{status:letter?.state.complete?"COMPLETE":c.session.status==="READY"?"WAITING_START":"COLLECTING",
          length:letter?.state.password.length||0,fragments,ownClosed:!!letter?.ownClosed,
          completedParticipants:letter?.completed??0,activeParticipants:letter?.active.length||0,
          canSubmit:c.session.status==="RUNNING"&&!!letter?.allClosed&&!letter.state.complete,
          pointsAwarded:letter?.state.pointsAwarded||0}};
    });
  }
  async function submitInfo(request){
    const target=request.data?.targetAgencyId,phrase=request.data?.phrase;
    if(!A.includes(target)||typeof phrase!=="string"||!phrase.trim()||phrase.length>256)fail("invalid-argument","Choisissez l'agence et saisissez une phrase complète.");
    return db.runTransaction(async tx=>{
      const c=await read(tx,request,["RUNNING"]);if(!c.enabled)fail("failed-precondition","Cette partie n'utilise pas les informations collectées.");
      if(c.player.agencyId===target)fail("failed-precondition","Cette information concerne votre propre agence.");
      const protocols=c.rules.protocols[target];
      if(!protocols)fail("failed-precondition","Protocole adverse non configuré.");
      const matches=["approachPhrase","confirmationPhrase"].filter(k=>C.phraseMatches(phrase,protocols[k],c.rules.settings.phraseTolerance));
      const key=matches.length===1?matches[0]:null;
      const rateRef=c.ref.collection("eventRateLimits").doc(`INFO-${c.playerId}`),scoreRef=c.ref.collection("scores").doc(target);
      const receiptRef=key?c.ref.collection("collectedInfoReceipts").doc(`${c.player.agencyId}-${target}-${key}`):null;
      const [rateSnap,scoreSnap,receiptSnap]=await Promise.all([tx.get(rateRef),tx.get(scoreRef),receiptRef?tx.get(receiptRef):Promise.resolve(null)]);
      if(receiptSnap?.exists)return {ok:true,status:"ALREADY_CONFIRMED",pointsLost:receiptSnap.data().pointsLost,message:"Cette phrase a déjà été exploitée par votre agence. Aucune nouvelle perte de points."};
      const now=Timestamp.now(),at=now.toMillis(),rate=rateSnap.exists?rateSnap.data():{};
      if((rate.nextAttemptAt||0)>at)fail("resource-exhausted","Attendez quelques secondes avant une nouvelle transmission.");
      if((rate.attempts||0)>=50)fail("resource-exhausted","Limite de transmissions atteinte. Contactez l'organisateur.");
      if(!key){
        tx.set(rateRef,{attempts:(rate.attempts||0)+1,nextAttemptAt:at+20000});
        return {ok:true,status:"FAIL",message:"Information non authentifiée. Vérifiez votre source et la phrase complète."};
      }
      if(!scoreSnap.exists)fail("failed-precondition","Score de l'agence cible indisponible.");
      const score=scoreSnap.data(),before=numeric(score.score),loss=Math.min(before,c.rules.settings.phrasePenalty);
      const penalties=numeric(score.infoPenalties??0)+loss;
      tx.update(scoreRef,{score:before-loss,infoPenalties:penalties,updatedAt:now});
      tx.set(receiptRef,{schemaVersion:1,sourceAgencyId:c.player.agencyId,targetAgencyId:target,kind:key,pointsLost:loss,scoreBefore:before,scoreAfter:before-loss,createdAt:now});
      tx.set(rateRef,{attempts:(rate.attempts||0)+1,nextAttemptAt:at+20000});
      tx.set(c.ref.collection("events").doc(`COLLECTED_INFO__${receiptRef.id}`),{type:"COLLECTED_INFO_CONFIRMED",sourceAgencyId:c.player.agencyId,targetAgencyId:target,pointsLost:loss,createdAt:now});
      return {ok:true,status:"SUCCESS",pointsLost:loss,message:`Information authentifiée : ${target} perd ${Number(loss.toFixed(2))} points. Aucun point personnel ajouté.`};
    });
  }
  async function submitPassword(request){
    const value=request.data?.password;
    if(typeof value!=="string"||value.length>256||!value.trim())fail("invalid-argument","Saisissez le mot de passe collectif.");
    return db.runTransaction(async tx=>{
      const c=await read(tx,request,["RUNNING"]);if(!c.enabled)return {handled:false};
      const l=await letterContext(tx,c);
      if(l.state.complete)return {ok:true,handled:true,status:"SUCCESS",alreadyComplete:true,pointsAwarded:l.state.pointsAwarded,message:"Récompense finale déjà enregistrée. Aucun second versement."};
      const scoreRef=c.ref.collection("scores").doc(c.player.agencyId),rateRef=c.ref.collection("eventRateLimits").doc(`FINAL-${c.player.agencyId}`);
      const [scoreSnap,rateSnap]=await Promise.all([tx.get(scoreRef),tx.get(rateRef)]);
      if(!l.allClosed){if(l.changed)tx.set(l.stateRef,l.state);return {ok:true,handled:true,status:"WAITING",message:"Des agents actifs ont encore des missions à traiter. Rassemblez les lettres au fur et à mesure."};}
      const now=Timestamp.now(),rate=rateSnap.exists?rateSnap.data():{};
      if((rate.nextAttemptAt||0)>now.toMillis())fail("resource-exhausted","Attendez quelques secondes avant une nouvelle proposition collective.");
      const submitted=C.normalize(value).replace(/ /g,"");
      if(submitted!==l.state.password){
        if(l.changed)tx.set(l.stateRef,l.state);
        tx.set(rateRef,{nextAttemptAt:now.toMillis()+5000});
        return {ok:true,handled:true,status:"FAIL",message:"Mot de passe incorrect. Vérifiez les lettres et leur numéro de position."};
      }
      if(!scoreSnap.exists)fail("failed-precondition","Score d'agence indisponible.");
      const score=scoreSnap.data(),points=numeric(c.rules.finalPoints),after=numeric(score.score)+points,bonus=numeric(score.agencyBonus)+points;
      numeric(after);numeric(bonus);
      tx.update(scoreRef,{score:after,agencyBonus:bonus,updatedAt:now});
      tx.set(l.stateRef,{...l.state,complete:true,pointsAwarded:points,completedAt:now,activeParticipantsAtAward:l.active.length});
      tx.set(c.ref.collection("agencyMissions").doc(`M12-${c.player.agencyId}`),{missionId:"M12",agencyId:c.player.agencyId,type:"LETTER_PASSWORD",status:"COMPLETE",progressValue:"VALIDÉ",pointsAwarded:points,completedAt:now},{merge:true});
      tx.set(c.ref.collection("events").doc(`CHECKMATE_LETTERS__${c.player.agencyId}`),{type:"CHECKMATE_LETTERS_COMPLETE",agencyId:c.player.agencyId,pointsAgency:points,createdAt:now});
      return {ok:true,handled:true,status:"SUCCESS",alreadyComplete:false,pointsAwarded:points,message:`Mot de passe collectif validé : +${points} points pour votre agence.`};
    });
  }
  return Object.freeze({prepareCreation,ensureCourse,getState,submitInfo,submitPassword,version});
}
module.exports=Object.freeze({createEventRules});
