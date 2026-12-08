"use strict";
const crypto=require("node:crypto");
function createScanOperation({db,Timestamp,HttpsError}) {
  return async function run(request,handler) {
    const d=request.data||{};
    if(!request.auth?.uid)throw new HttpsError("unauthenticated","Identifiez-vous.");
    if(typeof d.operationId!=="string"||!/^[A-Za-z0-9_-]{8,100}$/.test(d.operationId)||!/^M\d{2}$/.test(d.missionId||""))throw new HttpsError("invalid-argument","Identifiant d'opération et mission obligatoires.");
    if(typeof d.playerId!=="string"||d.playerId.includes("/"))throw new HttpsError("invalid-argument","Identité invalide.");
    const ref=db.collection("sessions").doc(d.sessionId), receipt=ref.collection("admin").doc(`scan_${d.operationId}`);
    // Do not store QR credentials or answers in receipts or telemetry.
    const fingerprint=crypto.createHash("sha256").update(JSON.stringify([d.playerId,d.missionId,d.locationId])).digest("hex");
    const previous=await db.runTransaction(async tx=>{
      const [ss,ps,rs]=await Promise.all([tx.get(ref),tx.get(ref.collection("players").doc(d.playerId)),tx.get(receipt)]);
      if(!ss.exists||ss.data().status!=="RUNNING")throw new HttpsError("failed-precondition","Cette partie n'est pas en cours.");
      if(!ps.exists||ps.data().uid!==request.auth.uid)throw new HttpsError("permission-denied","Terminal non autorisé.");
      if(rs.exists){const old=rs.data();if(old.uid!==request.auth.uid||old.fingerprint!==fingerprint)throw new HttpsError("already-exists","Identifiant de scan déjà utilisé.");if(old.status==="COMPLETE")return old.result;if(old.status==="PROCESSING")throw new HttpsError("aborted","Validation en cours. Revenez au terminal pour vérifier l'état avant un nouvel essai.");}
      tx.set(receipt,{uid:request.auth.uid,fingerprint,status:"PROCESSING",createdAt:Timestamp.now()});return null;
    });
    if(previous)return previous;
    const started=Date.now();
    try{const result=await handler(request);const out={...result,operationId:d.operationId};await receipt.set({status:"COMPLETE",result:out,latencyMs:Date.now()-started,completedAt:Timestamp.now()},{merge:true});return out;}
    catch(e){await receipt.set({status:"ERROR",errorCode:e.code||"internal",latencyMs:Date.now()-started},{merge:true});throw e;}
  };
}
module.exports={createScanOperation};
