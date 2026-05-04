import admin from 'firebase-admin';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const serviceAccount = path.join(__dirname, 'serviceAccountKey.json');

let firebaseState = {
    db: null,
};

async function initializeFirebase() {
    try {
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
            databaseURL: "https://mysite-20444-default-rtdb.firebaseio.com"
        });
        firebaseState.db = admin.firestore();
        return true;
    } catch (error) {
        console.error("Firebase Admin SDK initialization error:", error);
        return false;
    }
}

export { initializeFirebase, firebaseState };