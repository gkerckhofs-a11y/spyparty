'use strict';
const crypto = require('node:crypto');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const core = require('./core');
const mailConfig = defineSecret('LIGHT_MAIL_CONFIG');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');


module.exports = function lightService(admin, recognitionProtocolFor) {
  const db = admin.firestore();
  const events = db.collection('lightEvents');
  const origin = () => process.env.LIGHT_PUBLIC_ORIGIN || `https://${process.env.GCLOUD_PROJECT}.web.app`;
  const link = (event, p) => `${origin()}/light/#dossier/${event.id}`;
  const organizer = request => {
    if (request.auth?.token.organizer !== true || request.auth.token.lightOnly) core.fail('Accès organisateur requis.', 'permission-denied');
  };
  function authenticatedEmail(request) {
    if (!request.auth || !request.auth.token.email || request.auth.token.lightOnly) core.fail('Connectez-vous avec votre e-mail et votre mot de passe.', 'unauthenticated');
    return core.email(request.auth.token.email);
  }
  function actor(request, event) {
    authenticatedEmail(request);
    if (!request.auth.token.email_verified) core.fail('Validez votre adresse e-mail avant d’ouvrir le dossier.', 'permission-denied');
    const p = core.entries(event).find(p => p.uid === request.auth.uid);
    if (!p) core.fail('Vous n’êtes pas inscrit à cet événement.', 'permission-denied');
    return p.id;
  }
  function publish(tx, ref, event, previous = {}) {
    event.revision++;
    tx.set(ref, event);
    tx.set(ref.collection('public').doc('info'), core.publicEvent(event));
    for (const agency of core.AGENCIES) tx.set(ref.collection('boards').doc(agency), core.boardView(event, agency));
    tx.set(ref.collection('public').doc('results'), core.finalView(event));
    for (const p of core.entries(event)) if (p.uid && (!previous[p.id] || previous[p.id].uid !== p.uid || previous[p.id].present !== p.present)) tx.set(ref.collection('access').doc(p.uid), {
      agencyId: p.agencyId, participantId: p.id, present: p.present
    });
  }
  async function mutate(eventId, fn) {
    const ref = events.doc(eventId);
    return db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) core.fail('Événement introuvable.', 'not-found');
      const event = snap.data();
      const previous = structuredClone(event.participants);
      const result = await fn(event, tx, ref);
      publish(tx, ref, event, previous);
      return result === undefined ? { ok: true } : result;
    });
  }
  function queueMail(event, p, tx, ref, force = false) {
    const now = Date.now();
    if (!force && p.lastEmailQueued && now - p.lastEmailQueued < 60000) return;
    p.lastEmailQueued = now; p.emailStatus = 'EN ATTENTE';
    const queueRef = ref.collection('emails').doc();
    p.lastEmailId = queueRef.id;
    tx.create(queueRef, { universeId:event.universeId || 'spy', participantId: p.id, to: p.email, name: event.name,
      personalUrl: link(event, p), status: 'PENDING', createdAt: now });
  }
  async function rateLimit(request, eventId) {
    const ip = request.rawRequest?.ip || 'unknown';
    const hour = Math.floor(Date.now() / 3600000);
    const ref = db.collection('lightRateLimits').doc(digest(`${eventId}|${ip}|${hour}`));
    await db.runTransaction(async tx => {
      const snap = await tx.get(ref), count = snap.exists ? snap.data().count : 0;
      if (count >= 600) core.fail('Trop de demandes. Réessayez plus tard.', 'resource-exhausted');
      tx.set(ref, { count: count + 1, expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + 86400000) });
    });
  }
  const api = onCall({ maxInstances: 20 }, async request => {
    try {
      const data = request.data || {}, action = data.action;
      if (action === 'list') {
        organizer(request);
        const rows = await events.orderBy('createdAt', 'desc').limit(100).get();
        return rows.docs.map(d => core.publicEvent(d.data()));
      }
      if (action === 'create') {
        organizer(request);
        const slug = core.text(data.settings?.name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 55) || 'operation';
        const id = `${slug}-${crypto.randomBytes(4).toString('hex')}`;
        const agencies = await db.collection('agencies').get();
        const protocols = Object.fromEntries(core.AGENCIES.map(a => [a, recognitionProtocolFor(a, agencies.docs.find(d => d.id === a)?.data() || {})]));
        const event = core.createEvent(id, data.settings, protocols);
        await db.runTransaction(async tx => {
          const ref = events.doc(id);
          const snap = await tx.get(ref);
          if (snap.exists) core.fail('Identifiant déjà utilisé.', 'already-exists');
          publish(tx, ref, event);
        });
        return { id };
      }
      const eventId = core.text(data.eventId, 100);
      if (!/^[a-z0-9-]+$/.test(eventId)) core.fail('Événement invalide.', 'invalid-argument');
      if (action === 'register') {
        const address = authenticatedEmail(request);
        if (core.email(data.participant?.email) !== address) core.fail('Utilisez l’adresse du compte connecté.', 'permission-denied');
        await rateLimit(request, eventId);
        return mutate(eventId, (event, tx, ref) => {
          const { participant, created } = core.register(event, data.participant || {});
          if (participant.uid && participant.uid !== request.auth.uid) core.fail('Cette inscription appartient à un autre compte.', 'permission-denied');
          if (!participant.uid && !request.auth.token.email_verified && !created) core.fail('Validez votre adresse e-mail.', 'permission-denied');
          participant.uid = request.auth.uid;
          queueMail(event, participant, tx, ref);
          // Never return an identity, token or existence flag to the registration form.
          return { ok: true };
        });
      }
      if (action === 'dossier') {
        const address = authenticatedEmail(request);
        const ref = events.doc(eventId);
        return db.runTransaction(async tx => {
          const snap = await tx.get(ref);
          if (!snap.exists) core.fail('Événement introuvable.', 'not-found');
          const event = snap.data();
          const p = core.entries(event).find(p => p.email === address);
          if (p && !p.uid && request.auth.token.email_verified) {
            p.uid = request.auth.uid;
            tx.set(ref.collection('access').doc(p.uid), { agencyId: p.agencyId, participantId: p.id, present: p.present });
          }
          const id = actor(request, event);
          event.participants[id].lastConnection = Date.now();
          tx.update(ref, { [`participants.${id}.lastConnection`]: Date.now(), [`participants.${id}.uid`]: request.auth.uid });
          return core.dossier(event, id);
        });
      }
      if (action === 'assign') return mutate(eventId, event => {
        core.assign(event, actor(request, event), data.participantId, data.agencyId);
      });
      organizer(request);
      if (action === 'inspect') {
        const snap = await events.doc(eventId).get();
        if (!snap.exists) core.fail('Événement introuvable.', 'not-found');
        const event = snap.data();
        // Tokens are only exposed by the explicit personalLink organizer action.
        const { protocols, ...details } = event;
        return { ...details, ...(core.entries(event).length ? {} : {codes:protocols}), participants: core.entries(event).map(p => {
          const { uid, ...safe } = p;
          return { ...safe, ...(p.doubleAgent ? { leakedPhrase: event.protocols[p.doubleAgent.targetAgencyId].approachPhrase } : {}) };
        }), registrationUrl: `${origin()}/event/${eventId}` };
      }
      if (action === 'personalLink') {
        const snap = await events.doc(eventId).get(), event = snap.data();
        if (!event?.participants[data.participantId]) core.fail('Participant introuvable.', 'not-found');
        return { url: link(event, event.participants[data.participantId]) };
      }
      return mutate(eventId, (event, tx, ref) => {
        if (action === 'configure') core.configure(event, data.settings);
        else if (action === 'presence') core.presence(event, data.participantId, data.present);
        else if (action === 'registration') {
          if (event.status === 'TERMINÉ') core.fail('L’opération est terminée.');
          event.registrationOpen = data.open === true;
        } else if (action === 'add') {
          const { participant } = core.register(event, data.participant || {}, Date.now(), true);
          core.prepareDoubles(event);
          queueMail(event, participant, tx, ref);
        } else if (action === 'edit') {
          if (['EN JEU', 'TERMINÉ'].includes(event.status)) core.fail('L’identité est figée après le lancement.');
          const p = event.participants[data.participantId];
          if (!p) core.fail('Participant introuvable.', 'not-found');
          const address = core.email(data.participant?.email);
          if (core.entries(event).some(other => other.id !== p.id && other.email === address)) core.fail('Cette adresse est déjà inscrite.', 'already-exists');
          p.firstName = core.text(data.participant.firstName, 60); p.lastName = core.text(data.participant.lastName, 60);
          if (p.email !== address) {
            if (p.uid) {
              tx.delete(ref.collection('access').doc(p.uid));
              p.uid = null;
            }
            p.email = address; p.emailStatus = 'NON ENVOYÉ';
            // Changing an address does not change agency or personal link.
          }
        } else if (action === 'resend') {
          const p = event.participants[data.participantId];
          if (!p) core.fail('Participant introuvable.', 'not-found');
          queueMail(event, p, tx, ref);
        } else core.transition(event, action);
      });
    } catch (error) {
      if (error instanceof core.GameError) throw new HttpsError(error.code, error.message);
      if (error instanceof HttpsError) throw error;
      console.error('Light API failed', { code: error.code || 'internal' });
      throw new HttpsError('internal', 'La transmission a échoué. Réessayez.');
    }
  });
  const deliver = onDocumentCreated({ document: 'lightEvents/{eventId}/emails/{emailId}', secrets: [mailConfig], retry: false }, async event => {
    const ref = event.data.ref;
    const claimed = await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (snap.data().status !== 'PENDING') return false;
      tx.update(ref, { status: 'SENDING' }); return true;
    });
    if (!claimed) return;
    const mail = event.data.data();
    let status = 'ENVOYÉ';
    try {
      const config = JSON.parse(mailConfig.value());
      const transporter = require('nodemailer').createTransport(config.transport);
      const from = config.from || 'SPY PARTY <Guillaume@leludificateur.be>';
      if (!config.transport) throw new Error('MAIL_CONFIGURATION');
      const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      if (['western','mafia'].includes(mail.universeId)) {
        const sender=typeof from==='string'?from.replace(/^SPY PARTY/i,'Le Ludificateur'):from;
        await transporter.sendMail({from:sender,to:mail.to,...require('./universes').invite(mail,escape)});
      } else await transporter.sendMail({ from, to: mail.to,
        subject: 'SPY PARTY — Votre dossier confidentiel',
        text: `AGENT,\n\nVotre inscription à Spy Party est confirmée pour ${mail.name}.\n\nVotre identité, votre protocole et vos instructions sont strictement confidentiels.\nNe transférez pas ce message. Ne montrez pas votre écran. Ne révélez pas votre agence.\n\nOUVRIR MON DOSSIER CONFIDENTIEL\n${mail.personalUrl}\n\nVos alliés sont quelque part parmi les invités. Retrouvez-les… sans permettre aux autres agences de comprendre qui vous cherchez.`,
        html: `<div style="background:#090c10;color:#f4f1e8;padding:32px;font-family:Arial"><p style="color:#e2c46d">SPY PARTY // 1964</p><h1>DOSSIER CONFIDENTIEL</h1><p>AGENT,</p><p>Votre inscription à <strong>${escape(mail.name)}</strong> est confirmée.</p><p>Votre identité, votre protocole et vos instructions sont strictement confidentiels.</p><p><strong>Ne transférez pas ce message. Ne montrez pas votre écran. Et surtout : ne révélez pas votre agence.</strong></p><p><a style="display:inline-block;background:#e2c46d;color:#090c10;padding:16px" href="${escape(mail.personalUrl)}">OUVRIR MON DOSSIER CONFIDENTIEL</a></p><p>Vos alliés sont quelque part parmi les invités. Retrouvez-les… sans permettre aux autres agences de comprendre qui vous cherchez.</p></div>`
      });
      await ref.update({ status: 'SENT', sentAt: Date.now() });
    } catch (_) {
      status = 'ÉCHEC D’ENVOI';
      // Do not log SMTP credentials, recipient, token, or provider response.
      await ref.update({ status: 'FAILED', failedAt: Date.now(), error: 'Vérifier le service transactionnel puis renvoyer.' });
    }
    await mutate(event.params.eventId, state => {
      const p = state.participants[mail.participantId];
      if (p && p.lastEmailId === event.params.emailId) p.emailStatus = status;
    });
  });
  return { lightApi: api, lightDeliverEmail: deliver };
};

