'use strict';
const {test,before,after}=require('node:test');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,onSnapshot}=require('firebase/firestore');
let env;
before(async()=>{
 env=await initializeTestEnvironment({projectId:'demo-spy-light',firestore:{host:'127.0.0.1',port:8088,rules:fs.readFileSync(require('node:path').join(__dirname,'../firestore.rules'),'utf8')}});
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();await Promise.all([
 setDoc(doc(db,'lightEvents/test'),{revealAt:0,participants:{p:{email:'private@example.test',agencyId:'SIS'}},protocols:{CIA:{confirmationPhrase:'SECRET'}}}),
 setDoc(doc(db,'lightEvents/test/access/alice'),{present:true,agencyId:'SIS',participantId:'p'}),
 setDoc(doc(db,'lightEvents/test/access/ally'),{present:true,agencyId:'SIS',participantId:'q'}),
 setDoc(doc(db,'lightEvents/test/access/absent'),{present:false,agencyId:'CIA',participantId:'r'}),
 setDoc(doc(db,'lightEvents/test/boards/SIS'),{assignments:{},roster:[]}),
 setDoc(doc(db,'lightEvents/test/boards/CIA'),{assignments:{},roster:[]}),
 setDoc(doc(db,'lightEvents/test/public/info'),{name:'Test',status:'EN JEU'}),
 setDoc(doc(db,'lightEvents/test/public/results'),{closed:false}),
 setDoc(doc(db,'lightEvents/test/emails/mail'),{personalUrl:'PRIVATE',to:'private@example.test'}),
 setDoc(doc(db,'agencies/CIA'),{approachPhrase:'PRIVATE'}),
 setDoc(doc(db,'config/app'),{secret:'PRIVATE'})
 ]);});
});
after(async()=>{await env.cleanup();});
const db=(uid='alice',verified=true)=>env.authenticatedContext(uid,{email:`${uid}@example.test`,email_verified:verified}).firestore();
test('anonymous can view event landing and locked result but nothing private',async()=>{const d=env.unauthenticatedContext().firestore();await assertSucceeds(getDoc(doc(d,'lightEvents/test/public/info')));await assertSucceeds(getDoc(doc(d,'lightEvents/test/public/results')));for(const p of ['lightEvents/test','lightEvents/test/boards/SIS','lightEvents/test/access/alice','lightEvents/test/emails/mail'])await assertFails(getDoc(doc(d,p)));});
test('verified present member reads own board but not enemy board or private state',async()=>{const d=db();await assertSucceeds(getDoc(doc(d,'lightEvents/test/boards/SIS')));for(const p of ['lightEvents/test/boards/CIA','lightEvents/test','lightEvents/test/access/alice','lightEvents/test/emails/mail','agencies/CIA','config/app'])await assertFails(getDoc(doc(d,p)));});
test('unverified account needs server binding, presence and the correct board',async()=>{
 const d=db('direct',false);
 const put=async fields=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'lightEvents/test/access/direct'),fields));
 const row={agencyId:'SIS',present:true,boundUid:'direct',participantId:'direct-player'};
 const board=doc(d,'lightEvents/test/boards/SIS');
 await assertFails(setDoc(doc(d,'lightEvents/test/access/direct'),row));
 await put({...row,boundUid:'other'});await assertFails(getDoc(board));
 await put(row);await assertSucceeds(getDoc(board));
 await assertFails(getDoc(doc(d,'lightEvents/test/boards/CIA')));
 await put({...row,present:false});await assertFails(getDoc(board));
});
test('unbound, absent and foreign-event accounts cannot read board',async()=>{await assertFails(getDoc(doc(db('alice',false),'lightEvents/test/boards/SIS')));await assertFails(getDoc(doc(db('absent'),'lightEvents/test/boards/CIA')));await assertFails(getDoc(doc(db('outsider'),'lightEvents/test/boards/SIS')));});
test('no client can write boards, public metadata, results or private documents',async()=>{for(const p of ['lightEvents/test/boards/SIS','lightEvents/test/public/info','lightEvents/test/public/results','lightEvents/test/access/alice','lightEvents/test'])await assertFails(setDoc(doc(db(),p),{tampered:true}));});
test('sealed event blocks even a verified member and cannot expose agency through access',async()=>{await env.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),'lightEvents/sealed'),{revealAt:Date.now()+600000});await setDoc(doc(ctx.firestore(),'lightEvents/sealed/access/alice'),{present:true,agencyId:'SIS'});await setDoc(doc(ctx.firestore(),'lightEvents/sealed/boards/SIS'),{});});await assertFails(getDoc(doc(db(),'lightEvents/sealed/boards/SIS')));await assertFails(getDoc(doc(db(),'lightEvents/sealed/access/alice')));});
test('two independent authenticated clients receive the same live board change',async()=>{
 const d1=db('alice'),d2=db('ally');
 const waitFor=(d)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>{off();reject(new Error('Realtime timeout'));},10000);const off=onSnapshot(doc(d,'lightEvents/test/boards/SIS'),snap=>{if(snap.data()?.assignments?.target==='KGB'){clearTimeout(timer);off();resolve(snap.data());}},reject);});
 const one=waitFor(d1),two=waitFor(d2);
 await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'lightEvents/test/boards/SIS'),{assignments:{target:'KGB'},roster:[{id:'target',name:'Marie Dupont'}]}));
 assert.deepEqual(await one,await two);
});
test('revoking presence immediately blocks subsequent reads',async()=>{await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'lightEvents/test/access/alice'),{present:false,agencyId:'SIS'}));await assertFails(getDoc(doc(db(),'lightEvents/test/boards/SIS')));});
