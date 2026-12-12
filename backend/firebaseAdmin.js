import admin from 'firebase-admin';
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { logTiming } from './utils/timing.js';

// Initialize Firebase Admin SDK
// For production: Use service account JSON file
// For development: Can use application default credentials or service account

let firebaseAdmin;

try {
    // Option 1: Using service account JSON (recommended for production)
    // Download from: Firebase Console > Project Settings > Service Accounts > Generate new private key
    // Save as serviceAccountKey.json in backend folder and add to .gitignore

    if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
        const serviceAccount = JSON.parse(readFileSync(process.env.FIREBASE_SERVICE_ACCOUNT_PATH, 'utf8'));
        firebaseAdmin = admin.initializeApp({
            credential: admin.credential.cert(serviceAccount)
        });
    } else {
        // Option 2: Using environment variables (alternative)
        // Set these in your .env file
        const serviceAccount = {
            projectId: process.env.FIREBASE_PROJECT_ID,
            privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
            clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        };

        if (serviceAccount.projectId && serviceAccount.privateKey && serviceAccount.clientEmail) {
            firebaseAdmin = admin.initializeApp({
                credential: admin.credential.cert(serviceAccount)
            });
        } else {
            logTiming('firebase.not_configured');
        }
    }
} catch (error) {
    console.error(JSON.stringify({ event: 'firebase.init_failed', code: error.code }));
}

export default firebaseAdmin;
export const auth = firebaseAdmin ? admin.auth() : null;
