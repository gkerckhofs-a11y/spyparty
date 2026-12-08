"use strict";
const V3 = require("./classic-v3");
function createControl({ db, Timestamp, HttpsError, gameElapsedMs }) {
  const fail=(code,message)=>{throw new HttpsError(code,message);};
  const id=(v)=>typeof v==="string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
  function auth(r, organizer=false) { if (!r.auth?.uid) fail("unauthenticated","Identifiez-vous."); if(organizer && r.auth.token?.organizer!==true) fail("permission-denied","Commande réservée à la régie."); }
  async function command(r) {
    auth(r); const d=r.data||{};
    if (!id(d.sessionId)||!id(d.operationId)||!V3.AGENCIES.includes(d.agencyId)) fail("invalid-argument","Commande incomplète.");
    const organizer=r.auth.token?.organizer===true;
    if (!organizer && (d.action!=="START" || !id(d.playerId))) fail("permission-denied","Commande réservée à la régie.");
    if (!organizer && !["M10","M11"].includes(d.missionId)) fail("invalid-argument","Opération inconnue.");
    if (!id(d.missionId) || !["START","EXTEND","RETRY","OPEN_FINAL"].includes(d.action)) fail("invalid-argument","Commande inconnue.");
    const reason=typeof d.reason==="string"?d.reason.trim():"";
    if(reason.length<5 || reason.length>500) fail("invalid-argument","Précisez le motif (5 à 500 caractères).");
    const ref=db.collection("sessions").doc(d.sessionId), mr=ref.collection("agencyMissions").doc(`${d.missionId}-${d.agencyId}`), receipt=ref.collection("admin").doc(`cmd_${d.operationId}`);
    return db.runTransaction(async tx=>{
      const [ss, runtime, old, done, ps, scenario]=await Promise.all([tx.get(ref),tx.get(db.collection("runtime").doc("active")),tx.get(mr),tx.get(receipt),tx.get(ref.collection("players")),tx.get(ref.collection("admin").doc("scenarioV3"))]);
      if(!ss.exists || !ss.data().classicV3 || !runtime.exists || runtime.data().sessionId!==d.sessionId) fail("failed-precondition","Cette session V3 n'est pas active.");
      const s={...ss.data(),eligibleRoster:scenario.exists?scenario.data().eligibleRoster:null}, players=ps.docs.map(p=>({...p.data(),id:p.id}));
      if(!organizer && !players.some(p=>p.id===d.playerId&&p.uid===r.auth.uid&&p.agencyId===d.agencyId&&p.participation?.status==="ACTIVE")) fail("permission-denied","Vous ne représentez pas cette agence.");
      const fingerprint=JSON.stringify([d.action,d.missionId,d.agencyId,reason,d.seconds||null]);
      if(done.exists) { if(done.data().uid!==r.auth.uid || done.data().fingerprint!==fingerprint) fail("already-exists","Identifiant de commande déjà employé."); return done.data().result; }
      if(s.status!=="RUNNING") fail("failed-precondition","La partie doit être en cours.");
      if(!old.exists) fail("not-found","État de mission absent.");
      const before=old.data(), now=Timestamp.now(); let patch={updatedAt:now};
      if(d.action==="START") {
        if(!["M10","M11"].includes(d.missionId)||before.status!=="READY") fail("failed-precondition","L'opération doit être prête avant le départ.");
        if(d.missionId==="M10") {
          const eligible=players.filter(p=>s.eligibleRoster?.[d.agencyId]?.includes(p.id)&&p.participation?.status==="ACTIVE");
          if(!eligible.length) fail("failed-precondition","Aucun participant éligible.");
          Object.assign(patch,{requiredPlayerIds:eligible.map(p=>p.id),requiredAgentCodes:eligible.map(p=>p.agentCode),requiredParticipants:Math.ceil(eligible.length*s.classicV3.quorum),presenceByPlayer:{},presenceCodes:{},windowSeconds:s.classicV3.missions.M10.windowSeconds});
        } else {
          const secrets=await tx.get(ref.collection("admin").doc(`flashM11_${d.agencyId}`));
          const ids=Object.keys(before.assignments||{});
          if(ids.length<2 || !secrets.exists || ids.some(p=>!before.assignments[p].locationId || !secrets.data().ownCodesByPlayer?.[p] || !secrets.data().deliveriesByPlayer?.[p])) fail("failed-precondition","Préparation Flash incomplète. Aucun chrono démarré.");
        }
        Object.assign(patch,{status:"ACTIVE",startedAt:now,startedGameElapsedMs:gameElapsedMs(s,now.toMillis()),attemptNumber:Number(before.attemptNumber||0)+1});
      } else if(d.action==="EXTEND") {
        if(before.status!=="ACTIVE" || !["M10","M11","M15"].includes(d.missionId) || !Number.isInteger(d.seconds)||d.seconds<1||d.seconds>900) fail("invalid-argument","Prolongation de 1 à 900 secondes sur une opération active uniquement.");
        if(d.missionId==="M10") patch.windowSeconds=Number(before.windowSeconds)+d.seconds;
        else patch.durationMinutes=Number(before.durationMinutes)+d.seconds/60;
      } else if(d.action==="RETRY") {
        if(d.missionId!=="M15" || before.status!=="FAILED" || Number(before.pointsAwarded||0)!==0) fail("failed-precondition","Seule une Triangulation expirée sans bonus peut être relancée.");
        Object.assign(patch,{status:"AVAILABLE",startedAt:null,startedGameElapsedMs:null,participantsByPlayer:{},participantCodes:{},scannedLocations:[],progressValue:"0/3",failedAt:null});
      } else {
        if(d.missionId!=="M12" || !["LOCKED","AVAILABLE"].includes(before.status)) fail("failed-precondition","Finale déjà ouverte ou terminée.");
        Object.assign(patch,{status:"ACTIVE",activatedAt:now,pointsAwarded:0,openedByOrganizer:true});
      }
      const result={ok:true,action:d.action,missionId:d.missionId,agencyId:d.agencyId,status:patch.status||before.status,operationId:d.operationId};
      tx.update(mr,patch);
      tx.set(receipt,{uid:r.auth.uid,fingerprint,result,createdAt:now});
      tx.set(ref.collection("events").doc(`REGIE_${d.operationId}`),{type:organizer?"ORGANIZER_INTERVENTION":"AGENCY_START",operatorUid:r.auth.uid,sessionId:d.sessionId,agencyId:d.agencyId,missionId:d.missionId,action:d.action,reason,beforeStatus:before.status,afterStatus:result.status,beforeWindowSeconds:before.windowSeconds||null,afterWindowSeconds:patch.windowSeconds||before.windowSeconds||null,beforeDurationMinutes:before.durationMinutes||null,afterDurationMinutes:patch.durationMinutes||before.durationMinutes||null,pointsDelta:0,createdAt:now});
      return result;
    });
  }
  async function report(r) {
    auth(r,true); if(!id(r.data?.sessionId))fail("invalid-argument","Session invalide.");
    const ref=db.collection("sessions").doc(r.data.sessionId);
    return db.runTransaction(async tx=>{
      const [ss,scores,missions,awards,events,players]=await Promise.all([tx.get(ref),tx.get(ref.collection("scores")),tx.get(ref.collection("agencyMissions")),tx.get(ref.collection("personalAwards")),tx.get(ref.collection("events")),tx.get(ref.collection("players"))]);
      if(!ss.exists||!ss.data().classicV3)fail("failed-precondition","Rapport réservé aux sessions V3.");
      const transfers=Object.fromEntries(V3.AGENCIES.map(a=>[a,0]));
      awards.docs.forEach(doc=>{const a=doc.data();if(a.missionId==="M14"&&a.targetAgencyId){transfers[a.agencyId]+=a.stolenPoints||0;transfers[a.targetAgencyId]-=a.stolenPoints||0;}});
      const data=ss.data(), ranking=data.eligibleCounts?V3.ranking(Object.fromEntries(scores.docs.map(x=>[x.id,x.data()])),data.eligibleCounts,transfers):[];
      return {ok:true,sessionId:ref.id,version:V3.VERSION,status:data.status,manifestHash:data.classicV3.sha256,ranking,
        missions:missions.docs.map(x=>({id:x.id,status:x.data().status,progress:x.data().progressValue,points:x.data().pointsAwarded||0})),
        players:players.docs.map(x=>({id:x.id,agencyId:x.data().agencyId,activated:!!x.data().uid,participation:x.data().participation?.status,lastSeenAt:x.data().lastSeenAt||null,missions:Object.fromEntries(Object.entries(x.data().missions||{}).map(([id,m])=>[id,{status:m.status,points:m.pointsAwarded||0}]))})),
        interventions:events.docs.filter(x=>x.data().type==="ORGANIZER_INTERVENTION").map(x=>x.data()),
        humanValidation:"NOT_PERFORMED",generatedAt:Timestamp.now()};
    });
  }
  async function reveal(r) {
    auth(r,true); const result=await report(r);
    if(result.status!=="FINISHED")fail("failed-precondition","Arrêtez les actions avant la révélation.");
    const ref=db.collection("sessions").doc(result.sessionId);
    await ref.collection("public").doc("resultsV3").set({ranking:result.ranking,version:V3.VERSION,revealedAt:Timestamp.now()});
    return {ok:true};
  }
  async function heartbeat(r) {
    auth(r); if(!id(r.data?.sessionId)||!id(r.data?.playerId))fail("invalid-argument","Identité invalide.");
    const ref=db.collection("sessions").doc(r.data.sessionId).collection("players").doc(r.data.playerId);
    return db.runTransaction(async tx=>{const p=await tx.get(ref);if(!p.exists||p.data().uid!==r.auth.uid)fail("permission-denied","Terminal non autorisé.");tx.update(ref,{lastSeenAt:Timestamp.now()});return {ok:true,serverTimeMs:Timestamp.now().toMillis()};});
  }
  return {command,report,reveal,heartbeat};
}
module.exports={createControl};
