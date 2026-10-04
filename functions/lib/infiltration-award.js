"use strict";
const P = require("./participation");
const Scoring = require("./scoring");
function createInfiltrationAward({db,Timestamp,HttpsError,getMission,normalizePlayerMissions,withMissionCompletion,intelFromTarget}){
  const fail=(message,code="failed-precondition")=>{throw new HttpsError(code,message);};
  const id=v=>{if(typeof v!=="string"||!v||v.length>128||v.trim()!==v||v.includes("/")||[".",".."].includes(v))fail("Identité d'infiltration invalide.","invalid-argument");return v;};
  const num=v=>{if(typeof v!=="number"||!Number.isFinite(v)||v<0||v>Number.MAX_SAFE_INTEGER)fail("Score d'infiltration invalide. Aucun total réinitialisé.");return v;};
  function active(p){try{return P.participationStatus(p)==="ACTIVE";}catch(_){fail("Participation d'infiltration incohérente.");}}
  function add(a,b){const total=num(a)+num(b);num(total);if(b>0&&total<=a)fail("Précision du score insuffisante.");return total;}
  async function run({sessionId,playerId,actorUid,targetToken},replayOnly){
    id(sessionId);id(playerId);const ref=db.collection("sessions").doc(sessionId),sourceRef=ref.collection("players").doc(playerId);
    const receiptRef=ref.collection("personalAwards").doc(`M14-${playerId}`),eventRef=ref.collection("events").doc(`INFILTRATION_SUCCESS__${playerId}`);
    const mission={...getMission()};
    return db.runTransaction(async tx=>{
      const ss=await tx.get(ref);if(!ss.exists||ss.data().fieldRulesVersion===undefined)return {handled:false};
      const session=ss.data();if(session.fieldRulesVersion!=="FIELD_V2"||session.participationMode!=="EXPLICIT_V1"||session.participationSchemaVersion!==1)fail("Version d'infiltration inconnue.");
      const [runtime,sourceSnap,receipt,event]=await Promise.all([tx.get(db.collection("runtime").doc("active")),tx.get(sourceRef),tx.get(receiptRef),tx.get(eventRef)]);
      if(!runtime.exists||runtime.data().sessionId!==sessionId||session.status!=="RUNNING")fail("Cette partie n'est plus en cours.");
      if(!sourceSnap.exists||!actorUid||sourceSnap.data().uid!==actorUid)fail("Cette carte ne correspond plus au terminal.","permission-denied");
      const source=sourceSnap.data();if(!active(source))fail("Ce personnage a quitté la partie.");
      if(!["SIS","CIA","KGB","SDECE"].includes(source.agencyId))fail("Agence d'infiltration invalide.");
      const raw=source.missions?.M14||{},norm=normalizePlayerMissions(source);
      if(receipt.exists){
        const r=receipt.data();if(raw.status!=="COMPLETE"||raw.awardReceiptId!==receiptRef.id||r.playerId!==playerId||r.agencyId!==source.agencyId||r.missionId!=="M14"||!event.exists)fail("Gain d'infiltration déjà enregistré avec un état incohérent.");
        return {handled:true,ok:true,status:"SUCCESS",alreadyComplete:true,message:"Infiltration déjà enregistrée. Aucun nouveau point transféré.",intelReward:r.intelReward,targetAgencyId:r.targetAgencyId,stolenPoints:r.stolenPoints};
      }
      if(event.exists||raw.awardReceiptId)fail("Historique d'infiltration incomplet. Aucun gain reconstitué.");
      if(raw.status==="COMPLETE")return {handled:true,ok:true,status:"SUCCESS",alreadyComplete:true,message:"Mission déjà accomplie. Aucun gain recalculé.",stolenPoints:0};
      if(replayOnly)fail("Cette mission exige la carte d'un agent étranger, pas une progression fournie.");
      if(mission.enabled===false||norm.activeMissionIds[0]!=="M14"||norm.missions.M14?.status!=="ACTIVE"||["FAILED","ABANDONED","DISABLED"].includes(raw.status))fail("Infiltration n'est pas la mission active.");
      if(typeof targetToken!=="string"||!targetToken.trim()||targetToken.length>512)fail("Carte d'infiltration invalide.","invalid-argument");
      const agents=await tx.get(db.collection("agents").where("qrToken","==",targetToken.trim()).limit(2));
      if(agents.size!==1||agents.docs[0].data().enabled===false)fail("Carte agent inconnue ou ambiguë.","not-found");
      const targetId=agents.docs[0].id;if(targetId===playerId)fail("Vous ne pouvez pas infiltrer votre propre carte.");
      const targetSnap=await tx.get(ref.collection("players").doc(targetId));if(!targetSnap.exists)fail("Cette carte ne participe pas à la session.");
      const target=targetSnap.data();if(!active(target)||target.agencyId===source.agencyId||!["SIS","CIA","KGB","SDECE"].includes(target.agencyId))fail("Une cible étrangère active est nécessaire.");
      const sourceScoreRef=ref.collection("scores").doc(source.agencyId),targetScoreRef=ref.collection("scores").doc(target.agencyId);
      const uniqueRef=ref.collection("infiltrations").doc(`M14__${targetId}__BY__${source.agencyId}`);
      const [unique,ownSnap,victimSnap,roster]=await Promise.all([tx.get(uniqueRef),tx.get(sourceScoreRef),tx.get(targetScoreRef),tx.get(ref.collection("players").where("agencyId","==",source.agencyId))]);
      if(mission.uniqueTargetPerAgency!==false&&unique.exists)fail("Cette identité a déjà été compromise par votre agence.","already-exists");
      if(!ownSnap.exists||!victimSnap.exists)fail("Score d'agence manquant.");
      const own=ownSnap.data(),victim=victimSnap.data(),rows=roster.docs.map(d=>({...d.data(),id:d.id}));let award;
      try{award=Scoring.calculatePersonalAward({points:mission.pointsAgent,activeAgencyParticipants:P.countActiveParticipants(rows,source.agencyId)});}catch(_){fail("Effectif ou gain d'infiltration invalide.");}
      const requested=num(mission.pointsAgency),available=num(victim.score),stolen=Math.min(requested,available);
      const ownAfter=add(add(own.score,award.agencyPoints),stolen),personalAfter=add(source.score,award.personalPoints);
      const bonusAfter=add(own.agencyBonus,stolen),contributionAfter=add(own.personalPoints,award.agencyPoints),lossAfter=add(victim.infiltrationLosses??0,stolen);
      if(!target.recognitionProtocol||![target.recognitionProtocol.approachPhrase,target.recognitionProtocol.confirmationPhrase,target.recognitionProtocol.gesture].some(v=>typeof v==="string"&&v.trim()))fail("Le protocole de cette cible est absent. Aucun faux renseignement attribué.");
      const intelReward=intelFromTarget(target,mission,source.agencyId),now=Timestamp.now();
      if(source.acquiredIntel!==undefined&&!Array.isArray(source.acquiredIntel))fail("Dossier des renseignements acquis invalide.");
      const acquired=[...(source.acquiredIntel||[])];const existing=acquired.find(i=>i.id===intelReward.id);
      if(existing&&existing.value!==intelReward.value)fail("Ce renseignement possède déjà un autre contenu.");
      if(!existing)acquired.push({...intelReward,sourceMission:"M14",acquiredAt:now});
      const next=withMissionCompletion(source,"M14",{progressValue:"1/1",compromisedPlayerId:targetId,compromisedAgentCode:target.agentCode,compromisedAgencyId:target.agencyId,completedAt:now,
        pointsAwarded:award.personalPoints,agencyPointsAwarded:award.agencyPoints,scorePolicyVersion:award.policyVersion,awardReceiptId:receiptRef.id});
      tx.update(sourceRef,{missions:next.missions,completedMissionIds:next.completedMissionIds,activeMissionIds:next.activeMissionIds,acquiredIntel:acquired,score:personalAfter});
      tx.update(sourceScoreRef,{score:ownAfter,personalPoints:contributionAfter,agencyBonus:bonusAfter,updatedAt:now});
      // Losses are separate from earned bonuses. Never create a negative bonus
      // bucket that would block the later letter-final reward.
      tx.update(targetScoreRef,{score:available-stolen,infiltrationLosses:lossAfter,updatedAt:now});
      tx.set(uniqueRef,{missionId:"M14",sourceAgencyId:source.agencyId,sourcePlayerId:playerId,sourceAgentCode:source.agentCode,targetAgencyId:target.agencyId,
        targetPlayerId:targetId,targetAgentCode:target.agentCode,compromisedAt:now,intelCategory:intelReward.category,intelValue:intelReward.value,stolenPoints:stolen,requestedSteal:requested});
      tx.set(receiptRef,{schemaVersion:1,missionId:"M14",playerId,agencyId:source.agencyId,...award,targetAgencyId:target.agencyId,targetPlayerId:targetId,
        stolenPoints:stolen,requestedSteal:requested,intelReward,createdAt:now,targetScoreBefore:available,targetScoreAfter:available-stolen});
      tx.set(eventRef,{type:"INFILTRATION_SUCCESS",missionId:"M14",playerId,targetPlayerId:targetId,targetAgencyId:target.agencyId,agencyId:source.agencyId,agentCode:source.agentCode,
        pointsAgent:award.personalPoints,agencyPoints:award.agencyPoints,pointsAgency:stolen,stolenPoints:stolen,targetPointsDelta:-stolen,receiptId:receiptRef.id,createdAt:now});
      return {handled:true,ok:true,status:"SUCCESS",message:`Infiltration réussie. ${stolen} points transférés de ${target.agencyId} à votre agence ; +${award.personalPoints} points personnels et +${Number(award.agencyPoints.toFixed(2))} points de contribution.`,intelReward,targetAgencyId:target.agencyId,stolenPoints:stolen};
    });
  }
  return Object.freeze({submit:args=>run(args,false),replay:args=>run(args,true)});
}
module.exports=Object.freeze({createInfiltrationAward});
