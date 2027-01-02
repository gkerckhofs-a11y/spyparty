'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const admin=require('../functions/node_modules/firebase-admin');
const core=require('../functions/light/core');
const service=require('../functions/light/service');
test('real Firestore transactions: simultaneous registration, no lost board writes, atomic closure',async()=>{
 const app=admin.initializeApp({projectId:'demo-spy-light'},'light-integration');
 const database=app.firestore();
 const facade={firestore:Object.assign(()=>database,{Timestamp:admin.firestore.Timestamp})};
 const api=service(facade,a=>({approachPhrase:a+' phrase',confirmationPhrase:a+' response',gesture:a+' gesture'})).lightApi;
 const org={uid:'org',token:{organizer:true,email:'org@example.test',email_verified:true}};
 const auth=i=>({uid:'integration-'+i,token:{email:`integration-${i}@example.test`,email_verified:false}});
 const eventId='integration-'+Date.now();
 const req=(action,extra={},who=org)=>api.run({data:{action,eventId,...extra},auth:who,rawRequest:{ip:'127.0.0.1'}});
 const ref=database.doc('lightEvents/'+eventId);
 try{
  await ref.set(core.createEvent(eventId,{name:'Concurrent test'},Object.fromEntries(core.AGENCIES.map(a=>[a,{approachPhrase:a+' phrase',confirmationPhrase:a+' response',gesture:a+' gesture'}]))));
  await Promise.all(Array.from({length:16},(_,i)=>req('register',{participant:{firstName:'Agent',lastName:String(i),email:auth(i).token.email}},auth(i))));
  let state=(await ref.get()).data();const people=Object.values(state.participants);assert.equal(people.length,16);assert.deepEqual(core.AGENCIES.map(a=>people.filter(p=>p.agencyId===a).length),[4,4,4,4]);
  for(const p of people)await req('presence',{participantId:p.id,present:true});await req('start');
  const actor=people[0],ally=people.find(p=>p.agencyId===actor.agencyId&&p.id!==actor.id);
  const byUid=uid=>auth(Number(uid.split('-').at(-1)));
  await assert.rejects(req('assign',{participantId:actor.id,agencyId:'CIA'},byUid(actor.uid)));
  await Promise.all([req('assign',{participantId:ally.id,agencyId:'CIA'},byUid(actor.uid)),req('assign',{participantId:actor.id,agencyId:'KGB'},byUid(ally.uid))]);
  state=(await ref.get()).data();assert.equal(state.boards[actor.agencyId][ally.id],'CIA');assert.equal(state.boards[actor.agencyId][actor.id],'KGB');
  await Promise.all([req('close'),req('close')]);state=(await ref.get()).data();assert.equal(state.status,'TERMINÉ');assert.equal(state.result.infiltrations,undefined);
  assert.deepEqual((await ref.collection('public').doc('results').get()).data().rankings,state.result.rankings);
  await assert.rejects(req('assign',{participantId:actor.id,agencyId:'CIA'},byUid(actor.uid)));
 }finally{await app.delete();}
});
