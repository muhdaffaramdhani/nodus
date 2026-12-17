import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/index.js';
import { HostedAuthProvider } from './hosted-auth.js';
import { HostedQuotaPolicy } from './hosted-quota.js';
import {
  HostedStubAuthProvider,
  HostedStubQuotaPolicy,
  HostedStubStorageProvider,
} from './hosted-stub.js';
import { LocalAuthProvider, LocalQuotaPolicy, LocalStorageProvider } from './local.js';
import type { ModeAdapters } from './types.js';

export function createAdapters(env: AppEnv, db?: AppDatabase): ModeAdapters {
  if (env.APP_MODE === 'local') {
    return {
      auth: new LocalAuthProvider(),
      storage: new LocalStorageProvider(env.LOCAL_DATA_DIR),
      quota: new LocalQuotaPolicy(),
    };
  }

  return {
    auth:
      db && env.SUPABASE_URL
        ? new HostedAuthProvider({ supabaseUrl: env.SUPABASE_URL, db })
        : new HostedStubAuthProvider(),
    storage: new HostedStubStorageProvider(),
    quota: db
      ? new HostedQuotaPolicy({
          db,
          timeZone: env.QUOTA_TIMEZONE,
          maxDocumentRetriesPerDay: env.MAX_DOCUMENT_RETRIES_PER_DAY,
        })
      : new HostedStubQuotaPolicy(),
  };
}

export * from './types.js';
export * from './local.js';
export * from './hosted-stub.js';
export * from './hosted-auth.js';
export * from './hosted-quota.js';
