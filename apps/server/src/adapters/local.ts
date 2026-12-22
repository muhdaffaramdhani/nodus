import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { DailyQuotaSummary } from '@nodus/shared';
import type {
  AuthContext,
  AuthProvider,
  QuotaAction,
  QuotaCheckResult,
  QuotaPolicy,
  StorageProvider,
} from './types.js';

export class LocalAuthProvider implements AuthProvider {
  async authenticate(_request: Request): Promise<AuthContext> {
    return {
      userId: 'local',
      role: 'admin',
    };
  }
}

export class LocalStorageProvider implements StorageProvider {
  private readonly baseDir: string;

  constructor(localDataDir: string) {
    this.baseDir = path.resolve(localDataDir, 'uploads');
  }

  private resolveSafePath(key: string): string {
    const normalizedKey = key.replace(/^[/\\]+/, '');
    if (!normalizedKey || normalizedKey.includes('\0')) {
      throw new Error('Kunci penyimpanan tidak valid');
    }
    const target = path.resolve(this.baseDir, normalizedKey);
    const relative = path.relative(this.baseDir, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('Akses path di luar direktori penyimpanan ditolak');
    }
    return target;
  }

  async put(key: string, data: Uint8Array): Promise<string> {
    const filePath = this.resolveSafePath(key);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, data);
    return key;
  }

  async get(key: string): Promise<Uint8Array | null> {
    const filePath = this.resolveSafePath(key);
    try {
      const buf = await readFile(filePath);
      return new Uint8Array(buf);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    const filePath = this.resolveSafePath(key);
    await rm(filePath, { force: true });
  }
}

export class LocalQuotaPolicy implements QuotaPolicy {
  async checkAndConsume(
    _userId: string,
    _action: QuotaAction,
    _email?: string,
  ): Promise<QuotaCheckResult> {
    return { allowed: true };
  }

  async checkDocumentProcessRetry(
    _userId: string,
    _documentId: string,
    _isRetry: boolean,
    _email?: string,
  ): Promise<QuotaCheckResult> {
    return { allowed: true };
  }

  async getDailyQuotaSummary(_userId: string, _email?: string): Promise<DailyQuotaSummary> {
    return {
      unlimited: true,
      timeZone: 'Asia/Jakarta',
      resetAt: new Date().toISOString(),
    };
  }
}
