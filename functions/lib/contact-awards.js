"use strict";
const P=require("./participation");
const S=require("./scoring");
const MISSIONS=["M01","M07"];
/** Invoked inside the existing contact validation transaction, never callable.
 * Plans only rewards the contact handler has just established as earned. */
function createContactAwards({db,Timestamp,HttpsError}){
  const fail=message=>{throw new HttpsError("failed-precondition",message);};
  const number=n=>{if(typeof n!=="number"||!Number.isFinite(n)||n<0||n>Number.MAX_SAFE_INTEGER)fail("Score de rencontre incohérent.");return n;};
  async function prepare(tx,sessionRef,missionId,candidates){
    if(!MISSIONS.includes(missionId))fail("Mission de rencontre invalide.");
    const ss=await tx.get(sessionRef);if(!ss.exists||!Object.hasOwn(ss.data(),"participationMode"))return null;
    const session=ss.data(),runtime=await tx.get(db.collection("runtime").doc("active"));
    if(session.participationMode!=="EXPLICIT_V1"||session.participationSchemaVersion!==1||session.status!=="RUNNING"||!runtime.exists||runtime.data().sessionId!==sessionRef.id)fail("Cette partie n'est plus en cours.");
    const roster=await tx.get(sessionRef.collection("players"));
    const rows=roster.docs.map(d=>({...d.data(),id:d.id}));
    const targets=candidates.filter(c=>c.earned);
    if(new Set(targets.map(c=>c.playerId)).size!==targets.length)fail("Récompense de rencontre répétée dans le même traitement.");
    const result={},writes=[],totals={};
    for(const target of targets){
      const p=rows.find(row=>row.id===target.playerId);
      if(!p||p.agencyId!==target.agencyId||P.participationStatus(p)!=="ACTIVE")fail("Un bénéficiaire n'est plus actif.");
      const ref=sessionRef.collection("personalAwards").doc(`${missionId}-${p.id}`);
      const event=sessionRef.collection("events").doc(`CONTACT_AWARD__${missionId}__${p.id}`);
      const [existing,oldEvent,score]=await Promise.all([tx.get(ref),tx.get(event),tx.get(sessionRef.collection("scores").doc(p.agencyId))]);
      if(existing.exists||oldEvent.exists)fail("Cette rencontre a déjà produit sa récompense. Aucun second gain.");
      if(!score.exists)fail("Score d'agence absent. Aucun total inventé.");
      let award;
      try{award=S.calculatePersonalAward({points:target.points,activeAgencyParticipants:P.countActiveParticipants(rows,p.agencyId)});}catch(_){fail("Effectif ou montant de rencontre invalide.");}
      number(p.score);number(p.score+award.personalPoints);number(score.data().score);number(score.data().personalPoints);
      const total=(totals[p.agencyId]||0)+award.agencyPoints;totals[p.agencyId]=total;
      number(score.data().score+total);number(score.data().personalPoints+total);
      const now=Timestamp.now();
      result[p.id]=award;
      writes.push([ref,{schemaVersion:1,sessionId:sessionRef.id,playerId:p.id,agencyId:p.agencyId,missionId,...award,
        reason:target.reason||"RECIPROCAL_CONTACT",createdAt:now,participationRevision:p.participation.revision}],
        [event,{type:"MISSION_COMPLETE",playerId:p.id,agencyId:p.agencyId,agentCode:p.agentCode,missionId,
          pointsAgent:award.personalPoints,agencyPoints:award.agencyPoints,receiptId:ref.id,createdAt:now}]);
    }
    return {byPlayer:result,agencyTotals:totals,record:()=>{for(const [ref,data]of writes)tx.set(ref,data);}};
  }
  async function replay({sessionId,playerId,missionId,uid}){
    const sessionRef=db.collection("sessions").doc(sessionId);
    return db.runTransaction(async tx=>{
      const ss=await tx.get(sessionRef);if(!ss.exists||!Object.hasOwn(ss.data(),"participationMode"))return {handled:false};
      const [ps,runtime,receipt]=await Promise.all([tx.get(sessionRef.collection("players").doc(playerId)),tx.get(db.collection("runtime").doc("active")),tx.get(sessionRef.collection("personalAwards").doc(`${missionId}-${playerId}`))]);
      if(ss.data().participationMode!=="EXPLICIT_V1"||ss.data().status!=="RUNNING"||!runtime.exists||runtime.data().sessionId!==sessionId)fail("La partie n'est plus en cours.");
      if(!ps.exists)fail("Le personnage ne participe plus.");
      const p=ps.data();if(P.participationStatus(p)!=="ACTIVE")fail("Le personnage ne participe plus.");
      if(!uid||p.uid!==uid)throw new HttpsError("permission-denied","Ce terminal n'est plus autorisé.");
      if(p.missions?.[missionId]?.status!=="COMPLETE")fail("La rencontre doit être confirmée par les deux agents avant tout gain.");
      return {handled:true,alreadyComplete:true,completed:false,points:receipt.exists?(receipt.data().personalPoints??receipt.data().points??0):0};
    });
  }
  return Object.freeze({prepare,replay});
}
module.exports=Object.freeze({createContactAwards});
