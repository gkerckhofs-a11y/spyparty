(function(root){
  "use strict";
  function subscribeAgency({sessionId,playerId,agencyId,query,watch,call,onError}){
    let closed=false,unsubscribe=null;
    call("preparePlayerAgencyAccess")({sessionId,playerId}).then(reply=>{
      if(closed)return;
      if(reply.data?.ok!==true||reply.data.sessionId!==sessionId||reply.data.playerId!==playerId||reply.data.agencyId!==agencyId)throw new Error("Accès agence non confirmé.");
      unsubscribe=watch(query);
    }).catch(()=>{if(!closed)onError("Les opérations d'agence n'ont pas pu être chargées. Actualisez le terminal ; votre dossier reste conservé.");});
    return ()=>{closed=true;unsubscribe?.();};
  }
  function mountOrganizer({host,call,getSessionId}){
    if(!host||document.getElementById("organizerRescue"))return null;
    const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
    const card=el("details");card.className="card";card.id="organizerRescue";
    const select=el("select"),mission=el("select");select.className=mission.className="input";select.setAttribute("aria-label","Participant concerné par la dispense");mission.setAttribute("aria-label","Mission impossible faute d'effectif");
    for(const [id,text]of [["M01","Family Reunion : agent isolé, sans points"],["M10","Rendezvous : effectif insuffisant, sans bonus"],["M15","Triangulation : effectif insuffisant, sans bonus"],["M11","Flash Transmission : moins de deux agents, sans bonus"]]){const option=el("option",text);option.value=id;mission.appendChild(option);}mission.value="M01";
    const refresh=el("button","LIRE LES PARTICIPANTS"),apply=el("button","CONFIRMER LA DISPENSE SANS POINTS"),message=el("p");refresh.type=apply.type="button";refresh.className="button";apply.className="button danger";message.setAttribute("role","status");
    card.append(el("summary","Intervention de secours — manque de participants"),el("p","Uniquement pour une partie V2 en cours. Le serveur vérifie l'effectif réel et refuse une dispense si la mission est réalisable. Aucun score antérieur ni rencontre n'est effacé."),refresh,select,mission,apply,message);host.appendChild(card);
    let closed=false,busy=false,sessionId=null;apply.disabled=true;
    refresh.onclick=async()=>{if(closed||busy)return;busy=true;refresh.disabled=true;apply.disabled=true;select.replaceChildren();sessionId=getSessionId();
      try{const data=(await call("getParticipationRoster")({sessionId})).data;if(closed||sessionId!==getSessionId())return;
        if(data.sessionId!==sessionId||!Array.isArray(data.players))throw new Error("roster");
        for(const p of data.players.filter(p=>p.status==="ACTIVE")){const option=el("option",`${p.agencyId} · ${p.agentCode}`);option.value=p.playerId;select.appendChild(option);}
        message.textContent="Sélectionnez le participant et l'épreuve bloquée. Une épreuve clôturée normalement ne sera pas modifiée.";apply.disabled=!select.children.length||data.status!=="RUNNING";
      }catch(_){if(!closed)message.textContent="Participants indisponibles. Actualisez avant d'intervenir.";}finally{busy=false;refresh.disabled=closed;}
    };
    apply.onclick=async()=>{if(closed||busy||apply.disabled||sessionId!==getSessionId())return;
      const request={sessionId,playerId:select.value,missionId:mission.value,confirm:true};
      if(!root.confirm("Débloquer cette situation d'effectif insuffisant SANS point pour l'épreuve concernée ?\n\nLes rencontres ne seront pas inventées et les scores antérieurs resteront conservés."))return;
      busy=true;apply.disabled=refresh.disabled=true;
      try{const result=(await call("resolveUnderstaffedMission")(request)).data;if(!closed&&sessionId===getSessionId())message.textContent=result.message||"Intervention non confirmée.";}
      catch(_){if(!closed)message.textContent="Intervention refusée ou non confirmée. Vérifiez l'effectif, le mode V2 et le déblocage de cette mission, puis actualisez. Ne retirez pas de joueur pour forcer une dispense.";}
      finally{busy=false;refresh.disabled=closed;}
    };
    return Object.freeze({dispose(){closed=true;apply.disabled=refresh.disabled=true;card.remove();}});
  }
  root.SpyReleaseSupport=Object.freeze({subscribeAgency,mountOrganizer});
})(globalThis);
