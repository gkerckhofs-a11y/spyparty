"use strict";
const P = require("./participation");
const Scoring = require("./scoring");
function createInfiltrationAward({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions, withMissionCompletion, intelFromTarget }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  function n(v) { if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) fail("Score ou montant d'infiltration invalide."); return v; }
  const add = (a,b) => { const c=n(a)+n(b);n(c);if(b>0&&c<=a)fail("Précision du score insuffisante.");return c; };
  async function submit(request) {
    if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Authentification requise.");
    const sid=request.data?.sessionId,pid=request.data?.playerId,token=request.data?.targetToken;
    if (![sid,pid].every(v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v)) || typeof token!=="string" || !token || token.length>256) throw new HttpsError("invalid-argument", "Scan d'infiltration invalide.");
    const sessionRef=db.collection("sessions").doc(sid),playerRef=sessionRef.collection("players").doc(pid),receiptRef=sessionRef.collection("personalAwards").doc("M14-"+pid);
    const mission={...getMission()};
    return db.runTransaction(async tx=>{
      const [ss,runtime,ps,rs,agents]=await Promise.all([tx.get(sessionRef),tx.get(db.collection("runtime").doc("active")),tx.get(playerRef),tx.get(receiptRef),tx.get(db.collection("agents").where("qrToken","==",token).limit(2))]);
      if(!ss.exists||ss.data().participationMode!=="EXPLICIT_V1"||ss.data().status!=="RUNNING"||!runtime.exists||runtime.data().sessionId!==sid)fail("Cette partie n'autorise plus l'infiltration.");
      if(!ps.exists||ps.data().uid!==request.auth.uid)throw new HttpsError("permission-denied","Ce terminal ne possède plus cette carte.");
      const player=ps.data();if(P.participationStatus(player)!=="ACTIVE")fail("Ce personnage n'est plus actif.");
      if(agents.size!==1||agents.docs[0].data().enabled===false)fail("Carte adverse absente, ambiguë ou désactivée.");
      const tid=agents.docs[0].id;if(tid===pid)fail("Vous ne pouvez pas infiltrer votre propre carte.");
      if(rs.exists){const r=rs.data();let calc;try{calc=Scoring.calculatePersonalAward({points:r.rawPoints,activeAgencyParticipants:r.agencyParticipantsAtAward});}catch(_){fail("Reçu d'infiltration incohérent.");}
        if(r.missionId!=="M14"||r.playerId!==pid||r.targetPlayerId!==tid||r.agencyId!==player.agencyId||r.agencyPoints!==calc.agencyPoints||r.personalPoints!==calc.personalPoints||player.missions?.M14?.status!=="COMPLETE")fail("Gain d'infiltration déjà présent avec un état incohérent.");
        return {ok:true,status:"SUCCESS",alreadyComplete:true,message:"Infiltration déjà enregistrée. Aucun nouveau vol ni versement.",intelReward:r.intelReward,stolenPoints:r.stolenPoints,targetAgencyId:r.targetAgencyId};
      }
      const normalized=normalizePlayerMissions(player);
      if(mission.enabled===false||player.missions?.M14?.status!=="ACTIVE"||normalized.activeMissionIds[0]!=="M14")fail("Infiltration n'est pas votre mission active.");
      const targetRef=sessionRef.collection("players").doc(tid),markerRef=sessionRef.collection("infiltrations").doc(`M14__${tid}__BY__${player.agencyId}`);
      const [targetSnap,marker,roster]=await Promise.all([tx.get(targetRef),tx.get(markerRef),tx.get(sessionRef.collection("players"))]);
      if(!targetSnap.exists||P.participationStatus(targetSnap.data())!=="ACTIVE")fail("Ce personnage adverse n'est pas actif.");
      const target=targetSnap.data();if(target.agencyId===player.agencyId)fail("Choisissez une agence adverse.");
      if(mission.uniqueTargetPerAgency!==false&&marker.exists)throw new HttpsError("already-exists","Cette identité a déjà été compromise par votre agence.");
      const scoreRef=sessionRef.collection("scores").doc(player.agencyId),targetScoreRef=sessionRef.collection("scores").doc(target.agencyId);
      const [scoreSnap,targetScoreSnap,eventSnap]=await Promise.all([tx.get(scoreRef),tx.get(targetScoreRef),tx.get(sessionRef.collection("events").doc("PRORATA_M14__"+pid))]);
      if(!scoreSnap.exists||!targetScoreSnap.exists||eventSnap.exists||player.missions.M14.awardReceiptId)fail("Historique ou scores d'infiltration incohérents.");
      const score=scoreSnap.data(),targetScore=targetScoreSnap.data(),rows=roster.docs.map(d=>({...d.data(),id:d.id}));
      let award;try{award=Scoring.calculatePersonalAward({points:mission.pointsAgent,activeAgencyParticipants:P.countActiveParticipants(rows,player.agencyId)});}catch(_){fail("Effectif ou points invalides.");}
      const stolen=Math.min(n(mission.pointsAgency),n(targetScore.score)),now=Timestamp.now();
      const intel=intelFromTarget(target,mission,player.agencyId);
      if(!intel?.id||!intel.value||intel.value.includes("Renseignement indisponible"))fail("Le protocole adverse est indisponible. Aucun faux renseignement attribué.");
      if(player.acquiredIntel!==undefined&&!Array.isArray(player.acquiredIntel))fail("Dossier des renseignements incohérent.");
      const acquired=[...(player.acquiredIntel||[])];const prior=acquired.find(i=>i?.id===intel.id);if(prior&&prior.value!==intel.value)fail("Renseignement existant contradictoire.");
      if(!prior)acquired.push({...intel,sourceMission:"M14",acquiredAt:now});
      const next=withMissionCompletion(player,"M14",{progressValue:"1/1",completedAt:now,pointsAwarded:award.personalPoints,agencyPointsAwarded:award.agencyPoints,
        awardReceiptId:receiptRef.id,compromisedPlayerId:tid,compromisedAgentCode:target.agentCode,compromisedAgencyId:target.agencyId});
      for(const [id,old]of Object.entries(player.missions||{}))if(id!=="M14"&&next.missions[id])next.missions[id]={...next.missions[id],...old,status:next.missions[id].status};
      const newTotal=add(add(score.score,award.agencyPoints),stolen);
      tx.update(playerRef,{missions:next.missions,completedMissionIds:next.completedMissionIds,activeMissionIds:next.activeMissionIds,score:add(player.score,award.personalPoints),acquiredIntel:acquired});
      tx.update(scoreRef,{score:newTotal,personalPoints:add(score.personalPoints,award.agencyPoints),agencyBonus:add(score.agencyBonus,stolen),updatedAt:now});
      // Losses are accounted separately. Taking points from personal rewards must
      // not make the target's earned collective-bonus component negative.
      tx.update(targetScoreRef,{score:targetScore.score-stolen,infiltrationLosses:add(targetScore.infiltrationLosses??0,stolen),updatedAt:now});
      tx.set(receiptRef,{schemaVersion:1,sessionId:sid,playerId:pid,agencyId:player.agencyId,missionId:"M14",...award,targetPlayerId:tid,targetAgencyId:target.agencyId,stolenPoints:stolen,intelReward:intel,createdAt:now});
      tx.set(markerRef,{missionId:"M14",sourceAgencyId:player.agencyId,sourcePlayerId:pid,targetPlayerId:tid,targetAgencyId:target.agencyId,compromisedAt:now,stolenPoints:stolen});
      tx.set(sessionRef.collection("events").doc("PRORATA_M14__"+pid),{type:"INFILTRATION_SUCCESS",missionId:"M14",playerId:pid,agencyId:player.agencyId,targetPlayerId:tid,targetAgencyId:target.agencyId,
        pointsAgent:award.personalPoints,agencyPoints:award.agencyPoints,stolenPoints:stolen,pointsAgency:stolen,targetPointsDelta:-stolen,createdAt:now});
      return {ok:true,status:"SUCCESS",message:`Infiltration réussie : ${stolen} points transférés depuis ${target.agencyId}, +${award.personalPoints} points personnels et +${Number(award.agencyPoints.toFixed(2))} points agence au prorata.`,intelReward:intel,stolenPoints:stolen,targetAgencyId:target.agencyId};
    });
  }
  return Object.freeze({submit});
}
module.exports=Object.freeze({createInfiltrationAward});
