import { Db, MongoClient } from 'mongodb';
import { MONGO_DB_NAME, MONGO_URI, useFirestore } from './config.js';

let client: MongoClient | null = null;
let mongoDb: Db | null = null;
let ready = false;

export function isMongoReady(): boolean {
  return ready && mongoDb !== null;
}

export function getMongoDb(): Db | null {
  return mongoDb;
}

export function getMongoDbName(): string {
  return MONGO_DB_NAME;
}

/**
 * Connect to the temporary MongoDB database (only when Firestore is NOT active and MONGO_URI is set).
 * Safe & non-destructive: never drops or wipes collections, and falls back gracefully if unreachable.
 */
export async function initMongo(): Promise<boolean> {
  if (useFirestore) return false;
  if (!MONGO_URI) return false;
  if (ready && mongoDb) return true;

  try {
    client = new MongoClient(MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
    });
    await client.connect();
    mongoDb = client.db(MONGO_DB_NAME);
    await mongoDb.command({ ping: 1 });
    ready = true;
    console.log(`MongoDB temporary database connected (db: ${MONGO_DB_NAME})`);
    return true;
  } catch (err) {
    console.warn(
      'MongoDB connection failed, falling back to in-memory demo store:',
      err instanceof Error ? err.message : err
    );
    await closeMongo();
    return false;
  }
}

export async function closeMongo(): Promise<void> {
  ready = false;
  mongoDb = null;
  if (client) {
    try {
      await client.close();
    } catch {
      // ignore close errors on fallback
    }
    client = null;
  }
}
