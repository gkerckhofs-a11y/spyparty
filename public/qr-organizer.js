/* Organizer workflow only. Mounting never calls Firebase or generates keys.
 * No persistence/clipboard/secret display. The server gate remains authoritative. */
(function (root) {
  "use strict";
  const sameIdentity = (a, b) => !!a?.uid && a.uid === b?.uid && a.projectId === b?.projectId;
  const code = error => String(error?.code || "").split("/").pop();
  const definite = error => ["invalid-argument", "permission-denied", "unauthenticated", "failed-precondition", "already-exists", "not-found", "resource-exhausted"].includes(code(error));
  function serverError(error) {
    const messages = {
      "permission-denied": "Compte non autorisé. Aucun droit n'a été modifié.",
      unauthenticated: "Reconnectez le compte organisateur.",
      "already-exists": "Ce jeu existe déjà ou a été modifié/révoqué. Il n'a pas été remplacé.",
      "failed-precondition": "Autorisation serveur fermée, projet ou catalogue incompatible. Vérifiez la configuration sans modifier la partie en cours.",
      "invalid-argument": "Paquet ou confirmation refusé. Aucun secret n'est affiché.",
      "not-found": "Service ou configuration QR indisponible.",
      "resource-exhausted": "Capacité du service atteinte. Conservez votre sauvegarde."
    };
    return messages[code(error)] || "Réponse indisponible. Conservez votre sauvegarde privée.";
  }
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function mount({ host, call, getIdentity }) {
    if (!host || document.getElementById("qrAdmin")) return null;
    const identity = Object.freeze({ ...getIdentity() });
    const card = element("details", undefined, "card"); card.id = "qrAdmin";
    card.append(element("summary", "QR de lieux sécurisés — préparation"),
      element("p", "Version de test. Installer des empreintes ne lance ni ne modifie une partie. Les affiches imprimables et l'activation dans une nouvelle session restent séparées.", "muted"),
      element("p", `Projet ciblé : ${identity.projectId || "non identifié"}`));
    const button = (id, label) => { const n = element("button", label, "button"); n.id = id; n.type = "button"; return n; };
    const input = (id, label, type = "text") => {
      const n = element("input", undefined, type === "checkbox" ? "" : "input"); n.id = id; n.type = type; n.autocomplete = "off";
      const l = element("label", label); l.htmlFor = id; l.appendChild(n); card.appendChild(l); return n;
    };
    card.append(element("h3", "1. Lire le catalogue"));
    const load = button("qrAdminLoad", "LIRE LES DIX LIEUX"); card.appendChild(load);
    const catalogue = element("p", "Aucun catalogue chargé."); card.appendChild(catalogue);
    card.append(element("h3", "2. Préparer ou reprendre un jeu"));
    const name = input("qrAdminSet", "Nouvel identifiant du jeu (lettres, chiffres, tiret ou soulignement)"); name.maxLength = 64;
    const generate = button("qrAdminGenerate", "PRÉPARER LES CLÉS LOCALEMENT"); card.appendChild(generate);
    const summary = element("p", "Aucun paquet préparé."); card.appendChild(summary);
    card.append(element("h3", "3. Sauvegarder puis relire le fichier privé"),
      element("p", "Le fichier contient les clés des dix lieux. Gardez-le hors de GitHub, d'un dossier public et du site web. Ne le transmettez pas aux joueurs. Sa relecture ici reste locale.", "muted"));
    const save = button("qrAdminSave", "SAUVEGARDER LE PAQUET PRIVÉ"); card.appendChild(save);
    const upload = input("qrAdminBackup", "Ouvrir la sauvegarde privée enregistrée (ou reprendre un ancien paquet)", "file"); upload.accept = ".json,application/json";
    const checked = input("qrAdminSaved", "Je conserve ce fichier privé pour les futures réimpressions.", "checkbox");
    card.append(element("h3", "4. Installer uniquement les empreintes"));
    const phrase = element("p", "Une sauvegarde relue est obligatoire avant installation."); card.appendChild(phrase);
    const confirmation = input("qrAdminConfirmation", "Recopiez la confirmation du projet et du jeu affichée ci-dessus");
    const install = button("qrAdminInstall", "INSTALLER LES EMPREINTES"); install.className = "button primary"; card.appendChild(install);
    const reset = button("qrAdminReset", "FERMER CE PAQUET / RECOMMENCER"); card.appendChild(reset);
    const status = element("p"); status.id = "qrAdminStatus"; status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite"); card.appendChild(status);
    const printLink = element("a", "IMPRIMER / RÉIMPRIMER LES QR SAUVEGARDÉS", "button");
    printLink.href = "/qr-print.html"; printLink.target = "_blank"; printLink.rel = "noopener noreferrer";
    card.appendChild(printLink);
    host.appendChild(card);

    let descriptor = null, bundle = null, backupRead = false, pending = null, installed = false, blocked = false, busy = false, disposed = false;
    const downloads = new Set();
    const all = [load, name, generate, save, upload, checked, confirmation, install, reset];
    function alive() {
      if (disposed) return false;
      if (!sameIdentity(identity, getIdentity())) { dispose(); return false; }
      return true;
    }
    const expected = () => bundle ? `INSTALL ${identity.projectId}/${bundle.manifest.setId}` : "";
    function controls() {
      if (disposed) { all.forEach(n => { n.disabled = true; }); return; }
      load.disabled = busy || !!bundle || !!pending;
      name.disabled = busy || !descriptor || !!bundle;
      generate.disabled = busy || !descriptor || !!bundle;
      upload.disabled = busy || !descriptor || !!pending || installed;
      save.disabled = busy || !bundle;
      checked.disabled = busy || !backupRead || installed || !!pending;
      confirmation.disabled = busy || !backupRead || installed || !!pending;
      install.disabled = busy || installed || blocked || (!pending && (!bundle || !backupRead || !checked.checked || confirmation.value !== expected()));
      reset.disabled = busy || !!pending;
      install.textContent = pending ? "RÉESSAYER LA MÊME INSTALLATION" : "INSTALLER LES EMPREINTES";
    }
    function viewBundle() {
      summary.textContent = bundle ? `Jeu : ${bundle.manifest.setId} · 10 lieux · ${identity.projectId}. Aucune clé affichée.` : "Aucun paquet préparé.";
      phrase.textContent = bundle ? `Confirmation exacte : ${expected()}` : "Une sauvegarde relue est obligatoire avant installation.";
    }
    function invalidateBackup() { backupRead = false; checked.checked = false; confirmation.value = ""; }
    const validForHere = b => b.manifest.projectId === identity.projectId && b.manifest.catalogueSha256 === descriptor?.catalogueSha256;
    function revoke(url) { root.URL.revokeObjectURL(url); downloads.delete(url); }
    function unload(event) {
      if (bundle && !installed) { event.preventDefault(); event.returnValue = ""; }
    }
    root.addEventListener("beforeunload", unload);
    checked.onchange = confirmation.oninput = () => { if (alive()) controls(); };

    load.onclick = async () => {
      if (!alive() || load.disabled) return;
      busy = true; controls(); status.textContent = "Lecture du catalogue, aucune création de clé…";
      try {
        const response = await call("getLocationQrPreparation")({ expectedProjectId: identity.projectId });
        if (!alive()) return;
        if (response.data?.ok !== true) throw new Error("invalid response");
        const d = await root.SpyQrPack.descriptor(response.data.descriptor);
        if (!alive()) return;
        if (d.projectId !== identity.projectId) throw new Error("wrong project");
        descriptor = d;
        catalogue.textContent = d.locations.map(row => `${row.locationId} — ${row.name}`).join(" ; ");
        status.textContent = "Catalogue vérifié. Préparez un nouveau paquet ou ouvrez une sauvegarde privée existante.";
      } catch (error) { if (alive()) status.textContent = serverError(error); }
      finally { busy = false; controls(); }
    };
    generate.onclick = async () => {
      if (!alive() || generate.disabled) return;
      busy = true; invalidateBackup(); controls();
      try {
        const b = await root.SpyQrPack.prepare(descriptor, name.value);
        if (!alive()) return;
        if (!validForHere(b)) throw new Error("wrong pack");
        bundle = b; viewBundle();
        status.textContent = "Dix contenus de QR préparés localement, rien installé. Sauvegardez puis rouvrez le fichier privé pour vérifier la copie.";
      } catch (_) { if (alive()) status.textContent = "Préparation locale refusée. Vérifiez l'identifiant, HTTPS et la cryptographie du navigateur."; }
      finally { busy = false; controls(); }
    };
    save.onclick = () => {
      if (!alive() || save.disabled) return;
      let url, link;
      try {
        const blob = new root.Blob([JSON.stringify(bundle.pack, null, 2) + "\n"], { type: "application/json" });
        url = root.URL.createObjectURL(blob); downloads.add(url);
        link = element("a"); link.href = url;
        link.download = `location-qr-${identity.projectId}-${bundle.manifest.setId}.private.json`;
        link.hidden = true; document.body.appendChild(link); link.click();
        status.textContent = "Téléchargement demandé, pas encore vérifié. Rouvrez le fichier enregistré via le champ ci-dessus. Gardez cette sauvegarde en lieu sûr.";
        root.setTimeout(() => { if (downloads.has(url)) revoke(url); }, 60000);
      } catch (_) { if (url && downloads.has(url)) revoke(url); status.textContent = "Le téléchargement n'a pas pu être demandé. Rien n'est installé."; }
      finally { link?.remove(); }
    };
    upload.onchange = async () => {
      if (!alive() || upload.disabled) return;
      const file = upload.files?.[0]; if (!file) return;
      busy = true; invalidateBackup(); controls();
      try {
        const restored = await root.SpyQrPack.readBackup(file);
        if (!alive()) return;
        if (!validForHere(restored) || (bundle && bundle.manifestSha256 !== restored.manifestSha256)) throw new Error("mismatched backup");
        bundle = restored; name.value = restored.manifest.setId; backupRead = true;
        viewBundle();
        status.textContent = "Sauvegarde relue localement et cohérente avec les dix empreintes. Confirmez sa conservation et le projet avant installation.";
      } catch (_) { if (alive()) status.textContent = "Sauvegarde refusée : fichier incomplet, autre projet/catalogue ou clés différentes. Aucune installation effectuée."; }
      finally { upload.value = ""; busy = false; controls(); }
    };
    install.onclick = async () => {
      if (!alive() || install.disabled) return;
      if (!pending) {
        if (!root.confirm(`Installer les empreintes du jeu ${bundle.manifest.setId} dans ${identity.projectId} ?\n\n10 lieux. Aucune partie ne sera créée ou modifiée. Conservez la sauvegarde privée pour réimprimer les mêmes QR.`)) return;
        if (!alive()) return;
        pending = Object.freeze({ manifest: bundle.manifest, manifestSha256: bundle.manifestSha256, confirmation: expected(), privateBackupSaved: true });
      }
      const request = pending; busy = true; controls(); status.textContent = "Installation des empreintes en cours…";
      try {
        const response = await call("installLocationQrSet")(request);
        if (!alive()) return;
        const result = response.data;
        if (result?.ok !== true || result.projectId !== identity.projectId || result.setId !== request.manifest.setId ||
            result.locationCount !== 10 || result.sessionChanged !== false || typeof result.alreadyInstalled !== "boolean") throw new Error("unconfirmed installation");
        installed = true; pending = null;
        status.textContent = (result.alreadyInstalled ? "Installation déjà enregistrée et confirmée." : "Dix empreintes installées.") +
          " Aucune partie ni aucun score modifié. Gardez le fichier privé. Les affiches et l'activation du mode sécurisé restent des étapes séparées.";
      } catch (error) {
        if (alive()) {
          if (definite(error)) { pending = null; blocked = true; status.textContent = serverError(error) + " Ce paquet reste conservé en mémoire. Vérifiez avant de recommencer."; }
          else status.textContent = "Résultat incertain : l'installation a peut-être réussi. Réessayez exactement la même demande, sans recréer de clés. Gardez la sauvegarde privée.";
        }
      } finally { busy = false; controls(); }
    };
    reset.onclick = () => {
      if (!alive() || reset.disabled) return;
      if (bundle && !root.confirm("Fermer ce paquet local ? Conservez votre sauvegarde privée. Aucun jeu installé ne sera supprimé et aucune clé ne sera révoquée.")) return;
      for (const url of [...downloads]) revoke(url);
      descriptor = bundle = pending = null; installed = blocked = false; invalidateBackup(); name.value = ""; upload.value = "";
      catalogue.textContent = "Aucun catalogue chargé."; viewBundle(); controls(); status.textContent = "Paquet fermé localement. Aucun changement serveur.";
    };
    function dispose() {
      if (disposed) return;
      disposed = true; descriptor = bundle = pending = null; backupRead = false;
      for (const url of [...downloads]) revoke(url);
      root.removeEventListener("beforeunload", unload);
      name.value = upload.value = confirmation.value = ""; checked.checked = false;
      catalogue.textContent = ""; summary.textContent = ""; phrase.textContent = "";
      status.textContent = "Panneau fermé. Reconnectez le bon compte organisateur et reprenez la sauvegarde privée.";
      controls();
    }
    controls();
    return Object.freeze({ dispose });
  }
  root.SpyQrOrganizer = Object.freeze({ mount });
})(globalThis);
