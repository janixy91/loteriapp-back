"use strict";

const { applicationDefault, cert, getApps, initializeApp } = require("firebase-admin/app");
const { FieldPath, FieldValue, getFirestore } = require("firebase-admin/firestore");

function usageCollection() {
  let app = getApps().find((existing) => existing.name === "loteriapp-usage");
  if (!app) {
    const account = process.env.USAGE_FIREBASE_SERVICE_ACCOUNT;
    const credential = account ? cert(JSON.parse(account)) : applicationDefault();
    app = initializeApp({ credential }, "loteriapp-usage");
  }
  const environment = process.env.environment === "pro" ? "pro" : "dev";
  return getFirestore(app).collection(`loteriapp-usage-${environment}`);
}

async function increment(day, platform, counts) {
  const increments = Object.fromEntries(
    Object.entries(counts).map(([event, count]) => [event, FieldValue.increment(count)])
  );
  await usageCollection().doc(day).set({ [platform]: increments }, { merge: true });
}

async function read(from, to) {
  const result = await usageCollection()
    .orderBy(FieldPath.documentId())
    .startAt(from)
    .endAt(to)
    .get();
  return result.docs.map((doc) => doc.data());
}

module.exports = { increment, read };
