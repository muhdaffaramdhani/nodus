import type { AppEnv } from '../config/env.js';
import {
  HostedStubAuthProvider,
  HostedStubQuotaPolicy,
  HostedStubStorageProvider,
} from './hosted-stub.js';
import { LocalAuthProvider, LocalQuotaPolicy, LocalStorageProvider } from './local.js';
import type { ModeAdapters } from './types.js';

export function createAdapters(env: AppEnv): ModeAdapters {
  if (env.APP_MODE === 'local') {
    return {
      auth: new LocalAuthProvider(),
      storage: new LocalStorageProvider(env.LOCAL_DATA_DIR),
      quota: new LocalQuotaPolicy(),
    };
  }

  return {
    auth: new HostedStubAuthProvider(),
    storage: new HostedStubStorageProvider(),
    quota: new HostedStubQuotaPolicy(),
  };
}

export * from './types.js';
export * from './local.js';
export * from './hosted-stub.js';
