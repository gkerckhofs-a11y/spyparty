"use strict";
const MISSIONS=["M02","M10","M11","M12","M15"];
const AGENCIES=["SIS","CIA","KGB","SDECE"];
const FIELDS=["status","progressValue","startedAt","startedGameElapsedMs","durationMinutes","windowSeconds","completedAt","failedAt","activatedAt","updatedAt","pointsAwarded","requiredParticipants","requiredScans","requiredAgents","totalAgents","validatedCount","completedCount","locationId","locationName","type"];
function sanitize(data){
  if(!MISSIONS.includes(data?.missionId)||!AGENCIES.includes(data?.agencyId))throw new TypeError("Invalid agency view");
  const out={missionId:data.missionId,agencyId:data.agencyId};
  for(const key of FIELDS)if(data[key]!==undefined)out[key]=data[key];
  if(Array.isArray(data.requiredPlayerIds))out.requiredPlayerIds=data.requiredPlayerIds.filter(id=>typeof id==="string");
  if(data.assignments&&typeof data.assignments==="object")out.assignments=Object.fromEntries(Object.entries(data.assignments).map(([id,a])=>{
    const safe={};for(const field of ["locationId","locationName","scanned","validated","excused"])if(a?.[field]!==undefined)safe[field]=a[field];return [id,safe];
  }));
  if(data.participantsByPlayer&&typeof data.participantsByPlayer==="object")out.participantsByPlayer=Object.fromEntries(Object.keys(data.participantsByPlayer).map(id=>[id,true]));
  return out;
}
function createAgencyViews({db,HttpsError}){
  async function bind(sessionId,playerId,uid){
    const sessionRef=db.collection("sessions").doc(sessionId),ref=sessionRef.collection("terminalAccess").doc(uid);
    return db.runTransaction(async tx=>{
      const [ss,ps,binding]=await Promise.all([tx.get(sessionRef),tx.get(sessionRef.collection("players").doc(playerId)),tx.get(ref)]);
      if(!ss.exists||ss.data().eventRulesVersion!==2)return;
      if(!ps.exists||ps.data().uid!==uid||ps.data().participation?.status!=="ACTIVE")throw new HttpsError("permission-denied","L'accès de cette fiche a changé.");
      const value={playerId,agencyId:ps.data().agencyId};
      if(!binding.exists||binding.data().playerId!==playerId||binding.data().agencyId!==value.agencyId)tx.set(ref,value);
    });
  }
  async function sync(sessionId,docId){
    if(!/^M(?:02|10|11|12|15)-(?:SIS|CIA|KGB|SDECE)$/.test(docId))return;
    const ref=db.collection("sessions").doc(sessionId),raw=ref.collection("agencyMissions").doc(docId),view=ref.collection("agencyViews").doc(docId);
    return db.runTransaction(async tx=>{
      const [ss,source,old]=await Promise.all([tx.get(ref),tx.get(raw),tx.get(view)]);
      if(!ss.exists||ss.data().eventRulesVersion!==2)return;
      if(!source.exists){if(old.exists)tx.delete(view);return;}
      const value=sanitize(source.data());
      if(!old.exists||JSON.stringify(old.data())!==JSON.stringify(value))tx.set(view,value);
    });
  }
  async function syncAgency(sessionId,agencyId){for(const mid of MISSIONS)await sync(sessionId,`${mid}-${agencyId}`);}
  return Object.freeze({bind,sync,syncAgency});
}
module.exports=Object.freeze({sanitize,createAgencyViews});
