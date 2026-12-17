import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { AppDatabase } from '../db/index.js';
import { getAllowlistByEmail, normalizeEmail } from '../repositories/allowlist-repository.js';
import {
  ForbiddenError,
  UnauthorizedError,
  type AuthContext,
  type AuthProvider,
  type UserRole,
} from './types.js';

const ALLOWED_JWT_ALGORITHMS = ['ES256', 'RS256'] as const;

export interface HostedAuthProviderOptions {
  supabaseUrl: string;
  db: AppDatabase;
  /** Khusus untuk pengujian: injeksi JWKS lokal agar tidak memanggil jaringan. */
  jwksGetKey?: JWTVerifyGetKey;
}

function extractBearerToken(request: Request): string {
  const header = request.headers.get('authorization');
  if (!header) {
    throw new UnauthorizedError('Autentikasi diperlukan. Silakan masuk terlebih dahulu.');
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match?.[1]) {
    throw new UnauthorizedError('Format token autentikasi tidak valid.');
  }
  return match[1];
}

export class HostedAuthProvider implements AuthProvider {
  private readonly issuer: string;
  private readonly db: AppDatabase;
  private readonly jwks: JWTVerifyGetKey;

  constructor({ supabaseUrl, db, jwksGetKey }: HostedAuthProviderOptions) {
    const baseUrl = supabaseUrl.replace(/\/+$/, '');
    this.issuer = `${baseUrl}/auth/v1`;
    this.db = db;
    this.jwks = jwksGetKey ?? createRemoteJWKSet(new URL(`${this.issuer}/.well-known/jwks.json`));
  }

  async authenticate(request: Request): Promise<AuthContext> {
    const token = extractBearerToken(request);

    let sub: unknown;
    let emailClaim: unknown;

    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer,
        audience: 'authenticated',
        algorithms: [...ALLOWED_JWT_ALGORITHMS],
      });
      sub = payload.sub;
      emailClaim = payload.email;
    } catch (error) {
      if (error instanceof joseErrors.JWTExpired) {
        throw new UnauthorizedError('Sesi masuk Anda sudah kedaluwarsa. Silakan masuk kembali.');
      }
      throw new UnauthorizedError('Token autentikasi tidak valid.');
    }

    if (typeof sub !== 'string' || sub.trim().length === 0) {
      throw new UnauthorizedError('Token autentikasi tidak valid.');
    }
    if (typeof emailClaim !== 'string' || emailClaim.trim().length === 0) {
      throw new UnauthorizedError('Token autentikasi tidak memuat alamat email yang valid.');
    }

    const email = normalizeEmail(emailClaim);
    const allowlistEntry = await getAllowlistByEmail(this.db, email);

    if (!allowlistEntry) {
      throw new ForbiddenError(
        'Email Anda belum terdaftar dalam daftar akses. Hubungi admin untuk mendapatkan akses.',
      );
    }

    if (!allowlistEntry.active) {
      throw new ForbiddenError('Akun Anda sedang dinonaktifkan. Hubungi admin.');
    }

    // Role selalu dibaca dari tabel allowlist di DB, bukan dari klaim token
    const role: UserRole = allowlistEntry.role === 'admin' ? 'admin' : 'user';

    return {
      userId: sub.trim(),
      email,
      role,
    };
  }
}
