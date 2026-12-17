import {
  HostedNotImplementedError,
  type AuthContext,
  type AuthProvider,
  type QuotaAction,
  type QuotaCheckResult,
  type QuotaPolicy,
  type StorageProvider,
} from './types.js';

export class HostedStubAuthProvider implements AuthProvider {
  async authenticate(_request: Request): Promise<AuthContext> {
    throw new HostedNotImplementedError('AuthProvider');
  }
}

export class HostedStubStorageProvider implements StorageProvider {
  async put(_key: string, _data: Uint8Array): Promise<string> {
    throw new HostedNotImplementedError('StorageProvider');
  }

  async get(_key: string): Promise<Uint8Array | null> {
    throw new HostedNotImplementedError('StorageProvider');
  }

  async delete(_key: string): Promise<void> {
    throw new HostedNotImplementedError('StorageProvider');
  }
}

export class HostedStubQuotaPolicy implements QuotaPolicy {
  async checkAndConsume(
    _userId: string,
    _action: QuotaAction,
    _email?: string,
  ): Promise<QuotaCheckResult> {
    throw new HostedNotImplementedError('QuotaPolicy');
  }

  async checkDocumentProcessRetry(
    _userId: string,
    _documentId: string,
    _isRetry: boolean,
    _email?: string,
  ): Promise<QuotaCheckResult> {
    throw new HostedNotImplementedError('QuotaPolicy');
  }
}
