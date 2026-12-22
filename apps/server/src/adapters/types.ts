import type { DailyQuotaSummary } from '@nodus/shared';

export type UserRole = 'user' | 'admin';

export interface AuthContext {
  userId: string;
  email?: string;
  role: UserRole;
}

export interface AuthProvider {
  authenticate(request: Request): Promise<AuthContext>;
}

export interface StorageProvider {
  put(key: string, data: Uint8Array): Promise<string>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  getSignedUrl?(key: string): Promise<string>;
  createSignedUploadUrl?(key: string): Promise<{ signedUrl: string; token?: string }>;
  getPrefix?(
    key: string,
    maxBytes: number,
  ): Promise<{ prefix: Uint8Array; totalSize: number | null } | null>;
}

export type QuotaAction = 'upload' | 'quiz';

export interface QuotaCheckResult {
  allowed: boolean;
  remaining?: number;
  reason?: string;
  usageLogId?: string;
}

export interface QuotaPolicy {
  checkAndConsume(userId: string, action: QuotaAction, email?: string): Promise<QuotaCheckResult>;
  reserveUploadQuota?(userId: string, email?: string): Promise<QuotaCheckResult>;
  checkDocumentProcessRetry?(
    userId: string,
    documentId: string,
    isRetry: boolean,
    email?: string,
  ): Promise<QuotaCheckResult>;
  getDailyQuotaSummary?(userId: string, email?: string): Promise<DailyQuotaSummary>;
}

export interface ModeAdapters {
  auth: AuthProvider;
  storage: StorageProvider;
  quota: QuotaPolicy;
}

export class UnauthorizedError extends Error {
  readonly status = 401;

  constructor(message = 'Autentikasi diperlukan') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends Error {
  readonly status = 403;

  constructor(message = 'Akses ditolak') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class HostedNotImplementedError extends Error {
  readonly status = 501;

  constructor(component: string) {
    super(`Adapter hosted untuk ${component} belum diimplementasikan (lihat Fase 6)`);
    this.name = 'HostedNotImplementedError';
  }
}
