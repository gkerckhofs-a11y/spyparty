/* New event rules UI. Secrets are sent only to their callable, never placed in
 * a URL or browser storage. Only the requesting player's earned letters return. */
(function(root){
  "use strict";
  function el(tag,text,css){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(css)n.className=css;return n;}
  function mount({host,missionHost,rulesHost,getContext,call}){
    if(!host||!missionHost)return null;
    const initial=getContext(),identity={sessionId:initial.sessionId,playerId:initial.playerId};
    const section=(parent,title)=>{const n=el("section",undefined,"card");n.hidden=true;n.appendChild(el("h2",title));parent.appendChild(n);return n;};
    const info=section(host,"Informations collectées"),final=section(missionHost,"Checkmate — mot de passe collectif");
    const help=rulesHost?section(rulesHost,"Nouvelles règles de l'opération"):null;
    if(help)help.appendChild(el("p","Course Express indique deux lieux précis : seuls leurs QR comptent. Une phrase adverse authentifiée retire des points à cette agence, une seule fois par phrase pour votre agence. Quand votre dossier personnel est clos, votre lettre Checkmate apparaît : rassemblez les lettres numérotées pour former le mot de passe collectif. Les échecs et abandons clôturent aussi leurs missions, sans points ; ils ne rendent pas le final impossible. Si un agent quitte la partie, ses lettres manquantes sont redistribuées."));
    const label=(parent,title,input)=>{const l=el("label",title);l.appendChild(input);parent.appendChild(l);return input;};
    const target=el("select",undefined,"input"),blank=el("option","Agence concernée…");blank.value="";target.appendChild(blank);
    for(const agency of ["SIS","CIA","KGB","SDECE"].filter(a=>a!==initial.player?.agencyId)){const o=el("option",agency);o.value=agency;target.appendChild(o);}
    label(info,"Agence adverse",target);
    const phrase=el("textarea",undefined,"input");phrase.maxLength=256;phrase.rows=3;phrase.autocomplete="off";phrase.placeholder="Phrase d'approche ou réponse secrète entendue";
    label(info,"Phrase collectée",phrase);
    const explain=el("p","", "muted");info.appendChild(explain);
    const send=el("button","AUTHENTIFIER L'INFORMATION","button primary");send.type="button";info.appendChild(send);
    const infoStatus=el("p");infoStatus.setAttribute("role","status");info.appendChild(infoStatus);
    const progress=el("p"),letters=el("div",undefined,"badges"),detail=el("p",undefined,"muted");final.append(progress,letters,detail);
    const password=el("input",undefined,"input");password.maxLength=120;password.autocomplete="off";password.autocapitalize="characters";password.placeholder="Mot de passe reconstitué avec les lettres de votre agence";
    label(final,"Mot de passe collectif",password);
    const submit=el("button","TRANSMETTRE LE MOT DE PASSE","button primary");submit.type="button";final.appendChild(submit);
    const refreshButton=el("button","ACTUALISER LES LETTRES","button");refreshButton.type="button";final.appendChild(refreshButton);
    const finalStatus=el("p");finalStatus.setAttribute("role","status");final.appendChild(finalStatus);
    let disposed=false,busy=false,infoBusy=false,finalBusy=false,state=null;
    function context(){const c=getContext();return !disposed&&c.sessionId===identity.sessionId&&c.playerId===identity.playerId&&c.player?c:null;}
    function controls(){const c=context(),enabled=c?.session?.eventRulesVersion===2;info.hidden=final.hidden=!enabled;if(help)help.hidden=!enabled;
      const running=c?.session?.status==="RUNNING";send.disabled=!enabled||!running||infoBusy;submit.disabled=!enabled||!running||finalBusy||!state?.final?.canSubmit;
      refreshButton.disabled=busy||!enabled;}
    function safeError(e){const code=String(e?.code||"").split("/").pop();return code==="resource-exhausted"?"Trop de tentatives rapprochées. Patientez avant de réessayer.":code==="permission-denied"||code==="unauthenticated"?"Accès à la fiche modifié. Contactez l'organisateur.":"Transmission non confirmée. Réessayez ; une réussite déjà enregistrée ne sera pas comptée deux fois.";}
    async function refresh(){
      const c=context();controls();if(!c||c.session?.eventRulesVersion!==2||busy)return;
      busy=true;controls();
      try{
        const r=await call("getPlayerEventState")({...identity});if(!context())return;
        const s=r.data;if(!s?.ok||s.sessionId!==identity.sessionId||s.playerId!==identity.playerId||!s.enabled)throw new Error("state");
        state=s;const f=s.final;
        explain.textContent=`Phrase complète requise. Tolérance : ${Math.round((1-s.phraseTolerance)*100)} % d'erreurs après normalisation. Perte maximale : ${s.phrasePenalty} points, sans descendre sous zéro. Une même phrase ne peut être exploitée qu'une fois par votre agence.`;
        progress.textContent=f.status==="COMPLETE"?`Mot de passe validé : ${f.pointsAwarded} points attribués à votre agence.`:f.status==="WAITING_START"?"Les lettres seront réparties après le top départ.":`${f.completedParticipants}/${f.activeParticipants} dossiers actifs clos · ${f.length} position(s) dans le mot de passe.`;
        letters.replaceChildren(...(f.fragments||[]).map(p=>el("span",`${p.position} : ${p.letter}`,"badge live")));
        detail.textContent=f.ownClosed?f.fragments.length>1?"Vos lettres incluent des positions de secours pour remplacer un agent parti. Rassemblez les lettres de l'agence dans l'ordre des numéros.":"Votre lettre est débloquée. Rassemblez les lettres de l'agence dans l'ordre des numéros.":"Terminez votre parcours personnel pour débloquer votre lettre. Les dossiers encore ouverts doivent être traités avant la transmission finale.";
      }catch(e){if(context())finalStatus.textContent=safeError(e);}finally{busy=false;controls();}
    }
    send.onclick=async()=>{
      if(send.disabled||!context())return;
      if(!target.value||!phrase.value.trim()){infoStatus.textContent="Choisissez une agence et saisissez sa phrase complète.";return;}
      infoBusy=true;controls();
      try{const r=await call("submitCollectedInfo")({...identity,targetAgencyId:target.value,phrase:phrase.value});if(!context())return;
        infoStatus.textContent=r.data?.message||"Transmission non confirmée.";if(["SUCCESS","ALREADY_CONFIRMED"].includes(r.data?.status))phrase.value="";
      }catch(e){if(context())infoStatus.textContent=safeError(e);}finally{infoBusy=false;controls();}
    };
    submit.onclick=async()=>{
      if(submit.disabled||!context())return;
      if(!password.value.trim()){finalStatus.textContent="Reconstituez et saisissez le mot de passe.";return;}
      finalBusy=true;controls();
      try{const r=await call("submitCheckmate")({...identity,password:password.value});if(!context())return;
        finalStatus.textContent=r.data?.message||"Transmission non confirmée.";if(r.data?.status==="SUCCESS")password.value="";await refresh();
      }catch(e){if(context())finalStatus.textContent=safeError(e);}finally{finalBusy=false;controls();}
    };
    refreshButton.onclick=refresh;
    const timer=root.setInterval(()=>{const c=context();if(c?.session?.status==="RUNNING"&&document.visibilityState!=="hidden")refresh();},30000);
    function dispose(){if(disposed)return;disposed=true;root.clearInterval(timer);phrase.value=password.value="";state=null;letters.replaceChildren();info.remove();final.remove();help?.remove();}
    controls();return Object.freeze({refresh,dispose});
  }
  root.SpyEventRules=Object.freeze({mount});
})(globalThis);
