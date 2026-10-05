import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, collection, query, where, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

// Deliberately reject missing, remote or real-project environments. The rule
// library and every context below connect to the local emulator only.
const projectId='demo-spy-release-ci';
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Local Firestore emulator required at 127.0.0.1:8080. No fallback.');
if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== projectId) throw new Error('Refusing a non-demo project.');
const base='sessions/test-session';
let env;
before(async()=>{env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8080,rules:fs.readFileSync(new URL('../../firestore.rules',import.meta.url),'utf8')}});});
// URL above is adjusted below by a repository-relative read: tests/emulator -> root.
