/* Organizer-only recovery tools. No write on mount, no arbitrary score or mode edit. */
(function(root){
  "use strict";
  function mount({host,call,getContext}){
    if(!host||document.getElementById('fieldAdmin'))return null;
    const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
    const card=el('section');card.id='fieldAdmin';card.className='card';
    card.append(el('h2','Opérations terrain — suivi et secours'),el('p','Lettres Checkmate et agents isolés. Les interventions sont tracées et ne donnent aucun point fictif.'));
    const refresh=el('button','ACTUALISER LE SUIVI');refresh.type='button';refresh.className='button';card.appendChild(refresh);
    const status=el('p'),body=el('div');status.setAttribute('role','status');card.append(status,body);host.appendChild(card);
    let disposed=false,pending=false,revision=0;
    const live=(captured)=>!disposed&&getContext().sessionId===captured.sessionId&&getContext().uid===captured.uid&&!!captured.uid;
    async function load(){
      if(disposed||pending)return;const c={...getContext()},ticket=++revision;
      if(!c.sessionId){status.textContent='Aucune session active.';body.replaceChildren();return;}
      pending=true;refresh.disabled=true;
      try{
        const response=await call('getFieldAdministration')({sessionId:c.sessionId});if(!live(c)||ticket!==revision)return;
        const data=response.data;body.replaceChildren();
        if(!data?.enabled){status.textContent='Cette session conserve les règles historiques.';return;}
        status.textContent='État actuel des opérations Checkmate par lettres.';
        for(const row of data.agencies||[]){const p=el('p',`${row.agencyId} — ${row.finishedCount}/${row.participantCount} parcours clos · ${row.status} · ${row.letterCount} lettres`);body.appendChild(p);}
        if(!(data.isolatedAgents||[]).length){body.appendChild(el('p','Aucun agent isolé bloqué sur Family Reunion.'));return;}
        for(const player of data.isolatedAgents){
          const line=el('div'),label=el('p',`${player.agencyId} · Agent ${player.agentCode} : aucun collègue actif pour Family Reunion.`);
          const waive=el('button','PASSER M01 SANS POINTS');waive.type='button';waive.className='button';line.append(label,waive);body.appendChild(line);
          waive.onclick=async()=>{
            if(pending||!live(c))return;
            if(!root.confirm(`Débloquer l'Agent ${player.agentCode} sans points pour Family Reunion ?\n\nAucune rencontre ne sera inventée. La mission sera abandonnée et le parcours continuera.`))return;
            const reason=root.prompt('Motif enregistré dans le journal organisateur :','Aucun collègue actif dans cette agence');if(reason===null)return;
            pending=true;waive.disabled=true;refresh.disabled=true;
            try{const r=await call('waiveIsolatedFamily')({sessionId:c.sessionId,playerId:player.playerId,reason});if(live(c))status.textContent=r.data.message||'Intervention enregistrée.';}
            catch(_){if(live(c))status.textContent="Intervention non confirmée : l'effectif ou la mission a peut-être changé. Actualisez le suivi.";}
            finally{pending=false;refresh.disabled=false;waive.disabled=false;}
          };
        }
      }catch(_){if(live(c))status.textContent='Suivi indisponible. Aucun changement effectué.';}
      finally{pending=false;refresh.disabled=disposed;}
    }
    refresh.onclick=load;
    return Object.freeze({dispose(){disposed=true;revision++;refresh.disabled=true;body.replaceChildren();},contextChanged(){revision++;body.replaceChildren();status.textContent='La session a changé. Actualisez le suivi.';}});
  }
  root.SpyFieldAdmin=Object.freeze({mount});
})(globalThis);
