// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";

export const uploadsEnabled =
  String(import.meta.env.VITE_APP_ENABLE_UPLOADS || "false").toLowerCase() === "true";

let app = null;

const requiredFirebaseEnv = [
  ["VITE_APP_FIREBASE_API_KEY", import.meta.env.VITE_APP_FIREBASE_API_KEY],
  ["VITE_APP_FIREBASE_AUTH_DOMAIN", import.meta.env.VITE_APP_FIREBASE_AUTH_DOMAIN],
  ["VITE_APP_FIREBASE_PROJECT_ID", import.meta.env.VITE_APP_FIREBASE_PROJECT_ID],
  ["VITE_APP_FIREBASE_STORAGE_BUCKET", import.meta.env.VITE_APP_FIREBASE_STORAGE_BUCKET],
  ["VITE_APP_FIREBASE_MESSAGING_SENDER_ID", import.meta.env.VITE_APP_FIREBASE_MESSAGING_SENDER_ID],
  ["VITE_APP_FIREBASE_APP_ID", import.meta.env.VITE_APP_FIREBASE_APP_ID],
];

if (uploadsEnabled) {
  const missingFirebaseEnv = requiredFirebaseEnv
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missingFirebaseEnv.length > 0) {
    throw new Error(
      `Missing required Firebase environment variable${missingFirebaseEnv.length === 1 ? "" : "s"}: ${missingFirebaseEnv.join(", ")}`
    );
  }

  const firebaseConfig = {
    apiKey: import.meta.env.VITE_APP_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_APP_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_APP_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_APP_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_APP_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_APP_FIREBASE_APP_ID,
    measurementId: import.meta.env.VITE_APP_FIREBASE_MEASUREMENT_ID,
  };

  app = initializeApp(firebaseConfig);
}

export { app };
