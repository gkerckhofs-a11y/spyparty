/* Classic V3 UI: use only the authenticated player's existing snapshots. */
(function(root){
  "use strict";
  const VERSION="classic-3.0.0-rc.1";
  const operationId=()=>"V3_"+crypto.randomUUID().replace(/-/g,"");
  const element=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  function button(label,fn){const b=element("button",label);b.type="button";b.className="button";b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn();}finally{b.disabled=false;}};return b;}
  function ranking(host,rows){host.replaceChildren();const table=element("table");table.className="v3-ranking";const head=element("tr");for(const h of ["Rang","Agence","Effectif","Personnel","Collectif","Transferts","Brut","Ajusté"])head.append(element("th",h));table.append(head);for(const row of rows){const tr=element("tr");for(const v of [row.rank,row.agencyId,row.eligible,row.personal,row.collective,row.transfers,row.raw,row.adjusted])tr.append(element("td",typeof v==="number"?v.toLocaleString("fr-BE",{maximumFractionDigits:2}):v??"—"));table.append(tr);}host.append(table);}
  function player({host,session,player,missions,call,sessionId,playerId,errorText}){
    if(!host || !session?.classicV3)return;
    host.replaceChildren();host.hidden=!["M10","M11"].some(id=>missions[id]?.status==="READY");
    const title=element("h2","Mon agence — préparation des opérations");host.append(title);
    const status=element("p");status.setAttribute("role","status");host.append(status);
    for(const mid of ["M10","M11"]){const state=missions[mid];if(state?.status==="READY"){
      const name=session.classicV3.missions[mid].name;
      host.append(element("p",`${name} est prête. Réunissez votre agence avant de lancer le compte à rebours.`));
      host.append(button(`Lancer ${name}`,async()=>{if(!root.confirm(`Votre agence est-elle réunie et prête pour ${name} ? Le compte à rebours commencera immédiatement.`))return;try{await call("classicV3Command")({sessionId,playerId,agencyId:player.agencyId,missionId:mid,action:"START",reason:"Agence réunie et prête",operationId:operationId()});status.textContent="Départ confirmé par le serveur.";}catch(e){status.textContent=errorText(e);}}));
    }}
    const documents=document.getElementById("classicSecretDocuments");
    if(documents){documents.replaceChildren();for(const [id,doc] of Object.entries(player.secretDocuments||{})){const article=element("article");article.className="v3-document";article.append(element("h3",`${id} · ${doc.title}`),element("p",doc.text));documents.append(article);}if(player.flashM11?.receivedCode){const article=element("article");article.className="v3-document";article.append(element("h3","Flash Transmission"),element("p",`À transmettre à l'agent ${player.flashM11.recipientAgentCode} : ${player.flashM11.receivedCode}`));documents.append(article);}}
  }
  function organizer({host,call,getSessionId,errorText}){
    if(!host)return;
    const nav=element("nav");nav.className="v3-org-nav";nav.setAttribute("aria-label","Espaces de régie");
    const controls=element("section");controls.className="card";controls.id="v3-regie-controls";
    const panels={};for(const [id,label] of [["prepare","PRÉPARER"],["animate","ANIMER"],["arbitrate","ARBITRER"],["close","CLÔTURER"]]){const p=element("div");p.dataset.v3Panel=id;p.hidden=id!=="animate";panels[id]=p;host.append(p);const b=button(label,()=>{for(const [key,panel] of Object.entries(panels))panel.hidden=key!==id;nav.querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));});b.setAttribute("aria-pressed",String(id==="animate"));nav.append(b);}
    const take=(id,panel)=>{const node=document.getElementById(id);if(node){const card=node.closest("section.card")||node;panels[panel].append(card);}};
    for(const id of ["newSessionControls","intelNetworkStatus","cards","settingsStudio"])take(id,"prepare");
    for(const id of ["sessionState","scores","agencyMissionStatus","orgMsgResult"])take(id,"animate");
    for(const id of ["terminalRecoveryPanel","departureOrganizer"])take(id,"arbitrate");
    for(const id of ["qrAdmin","collectedInfoOrganizer"])take(id,"prepare");
    take("scoreAudit","close");
    // Existing recovery/departure panels remain accessible below the new navigation.
    const anchor=host.querySelector(".org-top");anchor?.after(nav);
    panels.arbitrate.append(controls);controls.append(element("h2","Intervention de régie"),element("p","Chaque intervention est journalisée. Aucun changement de points libre."));
    const field=(label,choices)=>{const wrap=element("label",label);const select=element("select");select.className="input";for(const [value,text] of choices){const option=element("option",text);option.value=value;select.append(option);}wrap.append(select);controls.append(wrap);return select;};
    const agency=field("Agence",["SIS","CIA","KGB","SDECE"].map(x=>[x,x]));
    const mission=field("Mission",["M10","M11","M15","M12"].map(x=>[x,x]));
    const action=field("Action",[["START","Démarrer une opération prête"],["EXTEND","Ajouter 120 secondes au délai"],["RETRY","Relancer Triangulation expirée"],["OPEN_FINAL","Ouvrir Checkmate sans bonus"]]);
    const reason=element("input");reason.className="input";reason.placeholder="Motif obligatoire";reason.setAttribute("aria-label","Motif de l'intervention");controls.append(reason);
    const status=element("p");status.setAttribute("role","status");controls.append(status);
    controls.append(button("Appliquer l'intervention",async()=>{if(!root.confirm(`${agency.value} · ${mission.value} : ${action.options[action.selectedIndex].text}. Aucun bonus automatique. Motif : ${reason.value}`))return;try{const r=await call("classicV3Command")({sessionId:getSessionId(),agencyId:agency.value,missionId:mission.value,action:action.value,seconds:120,reason:reason.value,operationId:operationId()});status.textContent=`Intervention enregistrée : ${r.data.status}.`;}catch(e){status.textContent=errorText(e);}}));
    controls.append(button("Préparer ou revérifier Flash",async()=>{try{const result=await call("classicV3PrepareFlash")({sessionId:getSessionId(),agencyId:agency.value,reason:reason.value});status.textContent=result.data.alreadyActive?"Préparation existante conservée.":"Préparation vérifiée. Le lancement reste volontaire.";}catch(e){status.textContent=errorText(e);}}));
    const summary=element("section");summary.className="card";summary.append(element("h2","Classement brut et ajusté"));const scores=element("div");scores.className="v3-table-scroll";const feedback=element("p");feedback.setAttribute("role","status");summary.append(scores,feedback);panels.animate.prepend(summary);
    let last=null;
    async function refresh(){try{const r=await call("classicV3Report")({sessionId:getSessionId()});last=r.data;ranking(scores,last.ranking);feedback.textContent=`${last.version} · ${last.status} · ${last.players.filter(p=>p.activated).length} cartes activées. Une carte activée n'indique pas une présence réseau.`;const alerts=last.missions.filter(m=>["PREPARING","FAILED"].includes(m.status));if(alerts.length)feedback.textContent+=" À vérifier : "+alerts.map(m=>`${m.id} ${m.status}`).join(" · ");}catch(e){feedback.textContent=errorText(e);}}
    summary.append(button("Actualiser le bilan V3",refresh));
    panels.close.append(element("h2","Clôture et révélation"),element("p","1. Arrêtez les actions dans Animer. 2. Vérifiez le bilan. 3. Publiez le classement."));
    panels.close.append(button("Exporter le bilan JSON",async()=>{await refresh();if(!last||last.sessionId!==getSessionId())return;const blob=new Blob([JSON.stringify(last,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob),a=element("a");a.href=url;a.download=`SpyParty-${last.sessionId}-bilan.json`;a.click();URL.revokeObjectURL(url);}));
    const projection=element("a","Ouvrir la projection sans informations privées");projection.className="button";projection.target="_blank";projection.rel="noopener";projection.onclick=()=>{projection.href="/projection-v3.html?session="+encodeURIComponent(getSessionId());};panels.close.append(projection);
    const closeStatus=element("p");closeStatus.setAttribute("role","status");panels.close.append(closeStatus);
    panels.close.append(button("Révéler le classement final",async()=>{if(!root.confirm("Publier le classement de la partie terminée ?"))return;try{await call("classicV3Reveal")({sessionId:getSessionId()});closeStatus.textContent="Classement publié.";}catch(e){closeStatus.textContent=errorText(e);}}));
    const build=element("p",`Client ${VERSION} · vérification serveur…`);nav.after(build);call("classicV3Build")({}).then(r=>{build.textContent=`Client ${VERSION} · serveur ${r.data.version} · règles déclarées ${r.data.rulesVersion} · recette humaine en attente.`;}).catch(()=>{build.textContent=`Client ${VERSION} · version serveur non confirmée.`;});
  }
  root.SpyClassicV3={VERSION,operationId,player,organizer,ranking};
})(globalThis);
