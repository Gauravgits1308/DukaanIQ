import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import type { DatabaseStatus } from '../../shared/types/api.js';

const READY_STATE_MAP: Record<number, Exclude<DatabaseStatus, 'not_configured'>> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export function getDatabaseStatus(): DatabaseStatus {
  if (!env.MONGODB_URI) {
    return 'not_configured';
  }

  return READY_STATE_MAP[mongoose.connection.readyState] ?? 'disconnected';
}

export async function connectDatabase(): Promise<void> {
  if (!env.MONGODB_URI) {
    console.info('[db] MONGODB_URI is not set; skipping MongoDB connection (Phase 1 default).');
    return;
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
  });
  console.info('[db] Connected to MongoDB.');
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  await mongoose.disconnect();
  console.info('[db] Disconnected from MongoDB.');
}
