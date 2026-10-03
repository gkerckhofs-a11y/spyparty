import admin from "firebase-admin";

admin.initializeApp({
  credential: admin.credential.applicationDefault()
});

const email = process.argv[2];

if (!email) {
  console.error('Usage: node set-organizer.mjs "ton@email.com"');
  process.exit(1);
}

const user = await admin.auth().getUserByEmail(email);
const claims = {
  ...(user.customClaims || {}),
  organizer: true
};

await admin.auth().setCustomUserClaims(user.uid, claims);
console.log(`Organisateur autorisé : ${user.email}`);
console.log(`UID : ${user.uid}`);
process.exit(0);
