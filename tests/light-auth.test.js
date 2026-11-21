'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {initializeApp,deleteApp}=require('firebase/app');
const {getAuth,connectAuthEmulator,createUserWithEmailAndPassword,signInWithEmailAndPassword,sendEmailVerification,applyActionCode,sendPasswordResetEmail,verifyPasswordResetCode,confirmPasswordReset,signOut}=require('firebase/auth');
const core=require('../functions/light/core');
test('email/password, email verification and password recovery preserve identity and agency',async()=>{
 const app=initializeApp({apiKey:'fake-api-key',projectId:'demo-spy-light'},'recovery-'+Date.now());
 const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:9098',{disableWarnings:true});
 try{
  const email=`recovery-${Date.now()}@example.test`,initial='choice123',replacement='newchoice456';
  const credential=await createUserWithEmailAndPassword(auth,email,initial);const uid=credential.user.uid;
  const state=core.createEvent('test',{name:'Recovery',doubles:false},{});
  const {participant}=core.register(state,{firstName:'Test',lastName:'Agent',email});participant.uid=uid;
  const agency=participant.agencyId;
  await sendEmailVerification(auth.currentUser);
  const codes=async()=>{const r=await fetch('http://127.0.0.1:9098/emulator/v1/projects/demo-spy-light/oobCodes');return (await r.json()).oobCodes;};
  const verification=(await codes()).find(c=>c.email===email&&c.requestType==='VERIFY_EMAIL');assert.ok(verification);
  await applyActionCode(auth,verification.oobCode);await auth.currentUser.reload();assert.equal(auth.currentUser.emailVerified,true);
  await signOut(auth);await sendPasswordResetEmail(auth,email);
  const reset=(await codes()).find(c=>c.email===email&&c.requestType==='PASSWORD_RESET');assert.ok(reset);
  assert.equal(await verifyPasswordResetCode(auth,reset.oobCode),email);await confirmPasswordReset(auth,reset.oobCode,replacement);
  await assert.rejects(signInWithEmailAndPassword(auth,email,initial));
  const returned=await signInWithEmailAndPassword(auth,email,replacement);assert.equal(returned.user.uid,uid);
  const existing=core.register(state,{email}).participant;assert.equal(existing.id,participant.id);assert.equal(existing.agencyId,agency);assert.equal(existing.uid,returned.user.uid);
 }finally{await deleteApp(app);}
});
