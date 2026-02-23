// Firebase Configuration for SUNTIME App
import { initializeApp } from 'firebase/app';
import { initializeAuth, getReactNativePersistence } from 'firebase/auth';
import { getFirestore, initializeFirestore, persistentLocalCache } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyC_hdl4GApTkbXLY7NP-Jth3bBHss1nIBc",
    authDomain: "suntime-03.firebaseapp.com",
    projectId: "suntime-03",
    storageBucket: "suntime-03.firebasestorage.app",
    messagingSenderId: "486387728301",
    appId: "1:486387728301:web:0e97989213cc2fa47a6b24",
    measurementId: "G-SZBYLMDLZP"
};

// Initialize Firebase
let app;
let auth;
let db;
let storage;

import { getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

try {
    if (getApps().length === 0) {
        app = initializeApp(firebaseConfig);

        // Initialize Auth with persistence
        auth = initializeAuth(app, {
            persistence: getReactNativePersistence(AsyncStorage)
        });

        // Initialize Firestore with long polling AND persistence
        db = initializeFirestore(app, {
            experimentalForceLongPolling: true,
            localCache: persistentLocalCache()
        });
    } else {
        app = getApp();
        auth = getAuth(app);
        db = getFirestore(app);
    }

    // Initialize Storage
    try {
        storage = getStorage(app);
    } catch (e) {
        storage = getStorage(app);
    }

} catch (error) {
    console.error('Firebase initialization error:', error);
}

export { app, auth, db, storage };
