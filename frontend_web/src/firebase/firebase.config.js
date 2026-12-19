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
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyA7ks8l7N4NZt4iORgC1DUS0WiR0y7QX9Y",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "fir-service-account-66a52.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "fir-service-account-66a52",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "fir-service-account-66a52.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "215116111375",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:215116111375:web:2afc150050213fc5b60d7a",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-C7GDNZVZWB"
};

// Khởi tạo Firebase App
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);

// Khởi tạo Firebase Auth
const auth = getAuth(app);

// Khởi tạo Firestore
const db = getFirestore(app);

export { app, auth, db, analytics };
