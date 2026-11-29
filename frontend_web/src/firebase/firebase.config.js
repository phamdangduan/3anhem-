// ============================================================
// FIREBASE CONFIGURATION - frontend_web
// ============================================================
// Thay thế các giá trị bên dưới bằng thông tin Firebase project của bạn.
// Lấy từ: Firebase Console -> Project Settings -> Your apps -> Web app
// ============================================================

import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getAnalytics } from "firebase/analytics";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyA-b3i_ryEnpGAr2kQCQo150umMtV5KCyc",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "socialtravelbooking-staging.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "socialtravelbooking-staging",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "socialtravelbooking-staging.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "655430695731",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:655430695731:web:a59bd853d3f6054cdb5c46",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-X1D2PLFLLP"
};

// Khởi tạo Firebase App
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);

// Khởi tạo Firebase Auth
const auth = getAuth(app);

// Khởi tạo Firestore
const db = getFirestore(app);

export { app, auth, db, analytics };
