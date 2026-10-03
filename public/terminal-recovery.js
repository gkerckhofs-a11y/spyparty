/* Recovery UI only. Does not initialize a session or change the current game. */
(function () {
  "use strict";
  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function recoveryUrl(grant) {
    const url = new URL('/recover.html', window.location.origin);
    // The secret is in the fragment, not in the HTTP request/query string.
    url.hash = new URLSearchParams({ sessionId: grant.sessionId, playerId: grant.playerId,
      recoveryToken: grant.recoveryToken, agentCode: grant.agentCode }).toString();
    return url.href;
  }
  function mountOrganizer({ call, getSessionId }) {
    const cards = document.getElementById('cards');
    if (!cards || document.getElementById('terminalRecoveryPanel')) return;
    const panel = element('section', '', 'card');
    panel.id = 'terminalRecoveryPanel';
    panel.append(element('div', 'ASSISTANCE AUX JOUEURS', 'eyebrow'));
    panel.append(element('h2', 'Récupérer une carte'));
    panel.append(element('p', 'Sessions de test EXPLICIT_V1 uniquement. Ce transfert conserve les points et la progression. Le lien est valable 10 minutes : transmettez-le uniquement au propriétaire de la carte.', 'muted'));
    const label = element('label', 'Matricule du joueur');
    label.htmlFor = 'recoveryAgentCode'; panel.append(label);
    const input = element('input', '', 'input'); input.id = 'recoveryAgentCode';
    input.placeholder = 'K12-845 / 006 / OSS104'; input.autocomplete = 'off'; panel.append(input);
    const issue = element('button', 'CRÉER UN LIEN DE RÉCUPÉRATION', 'button primary'); issue.type = 'button'; panel.append(issue);
    const output = element('div'); output.setAttribute('aria-live', 'polite'); panel.append(output);
    cards.closest('section').after(panel);
    issue.onclick = async () => {
      const sessionId = getSessionId(); const agentCode = input.value.trim();
      if (!sessionId || !agentCode) { output.textContent = 'Sélectionnez une session et indiquez le matricule.'; return; }
      if (!window.confirm('Autoriser la récupération de ' + agentCode + ' ? Le terminal actuel restera utilisable jusqu’à la reprise. Un lien précédent sera annulé.')) return;
      issue.disabled = true; output.textContent = 'Création de l’autorisation…';
      try {
        const result = await call('issueTerminalRecovery')({ sessionId, agentCode });
        const grant = result.data;
        if (getSessionId() !== sessionId || !panel.isConnected) return;
        output.replaceChildren(element('p', 'Carte ' + grant.agentCode + ' — valable jusqu’à ' + new Date(grant.expiresAtMs).toLocaleTimeString()));
        const link = element('textarea', '', 'input'); link.readOnly = true;
        link.setAttribute('aria-label', 'Lien confidentiel à transmettre au joueur'); link.value = recoveryUrl(grant); output.append(link);
        const copy = element('button', 'COPIER LE LIEN', 'button'); copy.type = 'button';
        copy.onclick = async () => {
          try { await navigator.clipboard.writeText(link.value); copy.textContent = 'LIEN COPIÉ'; }
          catch (_) { link.focus(); link.select(); copy.textContent = 'SÉLECTIONNÉ — COPIEZ LE TEXTE'; }
        };
        const cancel = element('button', 'ANNULER CETTE AUTORISATION', 'button'); cancel.type = 'button';
        cancel.onclick = async () => {
          cancel.disabled = true;
          try {
            await call('cancelTerminalRecovery')({ sessionId, playerId: grant.playerId, grantId: grant.grantId });
            output.textContent = 'Autorisation annulée. Le joueur et sa progression sont inchangés.';
          } catch (error) { output.append(element('p', error.message || 'Annulation impossible.')); cancel.disabled = false; }
        };
        output.append(copy, cancel);
      } catch (error) { output.textContent = error.message || 'Récupération indisponible.'; }
      finally { issue.disabled = false; }
    };
  }

  async function startPlayerRecovery() {
    const root = document.getElementById('recoveryApp');
    const params = new URLSearchParams(window.location.hash.slice(1));
    const payload = { sessionId: params.get('sessionId'), playerId: params.get('playerId'),
      recoveryToken: params.get('recoveryToken') };
    // Clear the bearer link from the address bar before any authentication action.
    window.history.replaceState({}, '', '/recover.html');
    const message = document.getElementById('recoveryMessage');
    const button = document.getElementById('recoverTerminal');
    if (!payload.sessionId || !payload.playerId || !/^[a-f0-9]{48}$/.test(payload.recoveryToken || '')) {
      message.textContent = 'Ouvrez le lien de récupération que l’organisateur vient de vous transmettre.';
      button.hidden = true; return;
    }
    const heading = root.querySelector('h1');
    heading.textContent = 'Récupérer la carte ' + (params.get('agentCode') || payload.playerId);
    message.textContent = 'Confirmez uniquement s’il s’agit de votre carte. Sa progression sera conservée. L’ancien terminal ne pourra plus se réattribuer cette carte.';
    const fb = firebase.app(); const auth = fb.auth();
    // Wait for persisted Auth before deciding whether anonymous sign-in is needed.
    await new Promise((resolve, reject) => {
      const unsub = auth.onAuthStateChanged(() => { unsub(); resolve(); }, reject);
    });
    button.onclick = async () => {
      button.disabled = true;
      try {
        // Fail before transfer if this browser cannot retain the recovered identity.
        localStorage.setItem('SPY_RECOVERY_STORAGE_CHECK', '1'); localStorage.removeItem('SPY_RECOVERY_STORAGE_CHECK');
        if (!auth.currentUser) await auth.signInAnonymously();
        const result = await fb.functions().httpsCallable('redeemTerminalRecovery')(payload);
        const r = result.data;
        localStorage.setItem('SPY_AGENT_TOKEN', r.token);
        localStorage.setItem('SPY_SESSION_ID', r.sessionId);
        localStorage.setItem('SPY_PLAYER_ID', r.playerId);
        message.textContent = 'Carte récupérée. Ouverture de votre dossier…';
        const url = new URL('/', window.location.origin); url.searchParams.set('t', r.token);
        window.location.replace(url.href);
      } catch (error) {
        message.textContent = error.message || 'Récupération impossible. Contactez l’organisateur.';
        button.disabled = false;
      }
    };
    button.disabled = false;
  }
  window.SpyRecovery = Object.freeze({ mountOrganizer, startPlayerRecovery, recoveryUrl });
  if (document.getElementById('recoveryApp')) startPlayerRecovery().catch(() => {
    document.getElementById('recoveryMessage').textContent = 'Connexion indisponible. Rouvrez le lien de récupération.';
  });
}());
