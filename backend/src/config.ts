import dotenv from 'dotenv';
import admin from 'firebase-admin';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Always load adsventures-lab-v2/backend/.env regardless of cwd (works in src/ and dist/backend/src/)
const envCandidates = [
  path.resolve(__dirname, '..', '.env'),
  path.resolve(__dirname, '..', '..', '..', '.env'),
];
for (const envPath of envCandidates) {
  dotenv.config({ path: envPath });
}

export const PORT = Number(process.env.PORT || 4000);
export const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173';
export const DEMO_MODE = process.env.DEMO_MODE !== 'false';
export const MONGO_URI = (process.env.MONGO_URI || '').trim();
export const MONGO_DB_NAME = (process.env.MONGO_DB_NAME || 'adsventures_lab_temp').trim();

// Pluggable single-sender email delivery for Password Recovery links
// Supported providers: 'smtp' | 'resend' | 'brevo' | 'ethereal'
export const MAIL_PROVIDER = (process.env.MAIL_PROVIDER || 'smtp').trim().toLowerCase();
export const MAIL_FROM = (
  process.env.MAIL_FROM ||
  process.env.SMTP_FROM ||
  process.env.SMTP_USER ||
  'AdsVentures Lab <no-reply@adsventureslab.local>'
).trim();

export const SMTP_HOST = (process.env.SMTP_HOST || '').trim();
export const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
export const SMTP_SECURE = process.env.SMTP_SECURE !== 'false';
export const SMTP_USER = (process.env.SMTP_USER || '').trim();
export const SMTP_PASS = (process.env.SMTP_PASS || '').trim();

export const RESEND_API_KEY = (process.env.RESEND_API_KEY || '').trim();
export const BREVO_API_KEY = (process.env.BREVO_API_KEY || '').trim();

export const USER_PORTAL_URL = (process.env.USER_PORTAL_URL || 'http://localhost:5173').replace(/\/+$/, '');
export const ADMIN_PORTAL_URL = (process.env.ADMIN_PORTAL_URL || 'http://localhost:5174').replace(/\/+$/, '');

const hasFirebaseCreds = Boolean(
  process.env.FIREBASE_PROJECT_ID &&
  process.env.FIREBASE_CLIENT_EMAIL &&
  process.env.FIREBASE_PRIVATE_KEY
);

let firebaseReady = false;

if (hasFirebaseCreds && !admin.apps.length) {
  try {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      }),
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET || undefined,
    });
    firebaseReady = true;
  } catch (err) {
    console.warn('Firebase Admin init failed, falling back to local demo store:', err);
  }
}

export const useFirestore = firebaseReady;
export const db = firebaseReady ? admin.firestore() : null;
export const authAdmin = firebaseReady ? admin.auth() : null;
