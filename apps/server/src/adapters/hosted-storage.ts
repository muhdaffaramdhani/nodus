import type { StorageProvider } from './types.js';

const DEFAULT_STORAGE_TIMEOUT_MS = 15_000;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export class StorageProviderError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = 'StorageProviderError';
    this.status = status;
  }
}

export interface SupabaseStorageProviderOptions {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucket: string;
  signedUrlExpiresSeconds?: number;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export function sanitizeAndEncodeStorageKey(rawKey: string): string {
  if (typeof rawKey !== 'string' || rawKey.length === 0) {
    throw new StorageProviderError('Path penyimpanan tidak valid.', 400);
  }
  if (
    rawKey.startsWith('/') ||
    rawKey.endsWith('/') ||
    rawKey.includes('\\') ||
    hasControlChar(rawKey)
  ) {
    throw new StorageProviderError('Path penyimpanan mengandung karakter terlarang.', 400);
  }

  const segments = rawKey.split('/');
  if (segments.some((seg) => seg.length === 0 || seg === '.' || seg === '..')) {
    throw new StorageProviderError('Path penyimpanan mengandung segmen terlarang.', 400);
  }

  return segments.map((seg) => encodeURIComponent(seg)).join('/');
}

function parseSupabaseOrigin(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new StorageProviderError('Konfigurasi SUPABASE_URL tidak valid.', 500);
  }
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new StorageProviderError('SUPABASE_URL harus menggunakan protokol HTTPS.', 500);
  }
  return parsed.origin;
}

export class SupabaseStorageProvider implements StorageProvider {
  private readonly supabaseOrigin: string;
  private readonly serviceRoleKey: string;
  private readonly encodedBucket: string;
  private readonly signedUrlExpiresSeconds: number;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor({
    supabaseUrl,
    serviceRoleKey,
    bucket,
    signedUrlExpiresSeconds = 60,
    timeoutMs = DEFAULT_STORAGE_TIMEOUT_MS,
    fetchFn = globalThis.fetch,
  }: SupabaseStorageProviderOptions) {
    if (!serviceRoleKey.trim()) {
      throw new StorageProviderError('Kredensial penyimpanan server belum dikonfigurasi.', 500);
    }
    if (!bucket.trim()) {
      throw new StorageProviderError('Nama bucket penyimpanan belum dikonfigurasi.', 500);
    }

    this.supabaseOrigin = parseSupabaseOrigin(supabaseUrl);
    this.serviceRoleKey = serviceRoleKey.trim();
    this.encodedBucket = encodeURIComponent(bucket.trim());
    this.signedUrlExpiresSeconds = signedUrlExpiresSeconds;
    this.timeoutMs = timeoutMs;
    this.fetchFn = fetchFn;
  }

  private buildAuthorizedRequest(
    pathSuffix: string,
    init: RequestInit,
  ): { url: string; init: RequestInit } {
    const url = new URL(`/storage/v1${pathSuffix}`, this.supabaseOrigin);
    if (url.origin !== this.supabaseOrigin) {
      throw new StorageProviderError('Tujuan permintaan penyimpanan tidak valid.', 400);
    }

    const headers = new Headers(init.headers);
    headers.set('apikey', this.serviceRoleKey);
    headers.set('Authorization', `Bearer ${this.serviceRoleKey}`);

    return {
      url: url.toString(),
      init: {
        ...init,
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      },
    };
  }

  private async executeFetch(pathSuffix: string, init: RequestInit): Promise<Response> {
    const req = this.buildAuthorizedRequest(pathSuffix, init);
    try {
      return await this.fetchFn(req.url, req.init);
    } catch (error) {
      const isTimeout =
        error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      if (isTimeout) {
        throw new StorageProviderError(
          'Waktu tunggu layanan penyimpanan habis. Silakan coba lagi.',
          504,
        );
      }
      throw new StorageProviderError('Gagal menghubungi layanan penyimpanan.', 502);
    }
  }

  private async throwForErrorResponse(res: Response, fallbackMessage: string): Promise<never> {
    // Jangan pernah menyertakan header Authorization, key, atau detail mentah ke pesan error
    await res.text().catch(() => '');
    if (res.status === 404) {
      throw new StorageProviderError('Berkas tidak ditemukan di penyimpanan.', 404);
    }
    if (res.status === 413) {
      throw new StorageProviderError('Ukuran berkas melebihi batas bucket penyimpanan.', 413);
    }
    if (res.status >= 400 && res.status < 500) {
      throw new StorageProviderError(fallbackMessage, 400);
    }
    throw new StorageProviderError(
      'Layanan penyimpanan sedang bermasalah. Silakan coba lagi.',
      502,
    );
  }

  async put(key: string, data: Uint8Array): Promise<string> {
    const encodedPath = sanitizeAndEncodeStorageKey(key);
    const bodyCopy = new Uint8Array(data.byteLength);
    bodyCopy.set(data);
    const res = await this.executeFetch(`/object/${this.encodedBucket}/${encodedPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-upsert': 'true',
      },
      body: new Blob([bodyCopy]),
    });

    if (!res.ok) {
      await this.throwForErrorResponse(res, 'Gagal mengunggah berkas ke penyimpanan.');
    }
    return key;
  }

  async get(key: string): Promise<Uint8Array | null> {
    const encodedPath = sanitizeAndEncodeStorageKey(key);
    const res = await this.executeFetch(`/object/${this.encodedBucket}/${encodedPath}`, {
      method: 'GET',
    });

    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      await this.throwForErrorResponse(res, 'Gagal mengunduh berkas dari penyimpanan.');
    }
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  }

  async delete(key: string): Promise<void> {
    const encodedPath = sanitizeAndEncodeStorageKey(key);
    const res = await this.executeFetch(`/object/${this.encodedBucket}/${encodedPath}`, {
      method: 'DELETE',
    });

    if (res.status === 404) {
      return;
    }
    if (!res.ok) {
      await this.throwForErrorResponse(res, 'Gagal menghapus berkas dari penyimpanan.');
    }
  }

  async getSignedUrl(
    key: string,
    expiresInSeconds = this.signedUrlExpiresSeconds,
  ): Promise<string> {
    const encodedPath = sanitizeAndEncodeStorageKey(key);
    const res = await this.executeFetch(`/object/sign/${this.encodedBucket}/${encodedPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: expiresInSeconds }),
    });

    if (!res.ok) {
      await this.throwForErrorResponse(res, 'Gagal membuat tautan unduhan sementara.');
    }

    const body = (await res.json().catch(() => null)) as { signedURL?: unknown } | null;
    if (!body || typeof body.signedURL !== 'string' || body.signedURL.length === 0) {
      throw new StorageProviderError('Respons tautan unduhan dari penyimpanan tidak valid.', 502);
    }

    if (body.signedURL.startsWith('http://') || body.signedURL.startsWith('https://')) {
      const parsed = new URL(body.signedURL);
      if (parsed.origin !== this.supabaseOrigin) {
        throw new StorageProviderError('Tautan unduhan dari penyimpanan tidak valid.', 502);
      }
      return parsed.toString();
    }

    const normalized = body.signedURL.startsWith('/') ? body.signedURL : `/${body.signedURL}`;
    return `${this.supabaseOrigin}/storage/v1${normalized}`;
  }

  async createSignedUploadUrl(key: string): Promise<{ signedUrl: string; token?: string }> {
    const encodedPath = sanitizeAndEncodeStorageKey(key);
    const res = await this.executeFetch(
      `/object/upload/sign/${this.encodedBucket}/${encodedPath}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      },
    );

    if (!res.ok) {
      await this.throwForErrorResponse(res, 'Gagal membuat tautan unggah sementara.');
    }

    const body = (await res.json().catch(() => null)) as {
      url?: unknown;
      signedURL?: unknown;
      token?: unknown;
    } | null;
    const rawUrl =
      typeof body?.url === 'string'
        ? body.url
        : typeof body?.signedURL === 'string'
          ? body.signedURL
          : null;
    if (!rawUrl || rawUrl.length === 0) {
      throw new StorageProviderError('Respons tautan unggah dari penyimpanan tidak valid.', 502);
    }

    let signedUrl: string;
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      const parsed = new URL(rawUrl);
      if (parsed.origin !== this.supabaseOrigin) {
        throw new StorageProviderError('Tautan unggah dari penyimpanan tidak valid.', 502);
      }
      signedUrl = parsed.toString();
    } else {
      const normalized = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
      signedUrl = `${this.supabaseOrigin}/storage/v1${normalized}`;
    }

    return {
      signedUrl,
      ...(typeof body?.token === 'string' && body.token.length > 0 ? { token: body.token } : {}),
    };
  }

  async getPrefix(
    key: string,
    maxBytes: number,
  ): Promise<{ prefix: Uint8Array; totalSize: number | null } | null> {
    const encodedPath = sanitizeAndEncodeStorageKey(key);
    const endByte = Math.max(0, maxBytes - 1);
    const res = await this.executeFetch(`/object/${this.encodedBucket}/${encodedPath}`, {
      method: 'GET',
      headers: {
        Range: `bytes=0-${endByte}`,
      },
    });

    if (res.status === 404) {
      return null;
    }
    if (!res.ok && res.status !== 206) {
      await this.throwForErrorResponse(res, 'Gagal memeriksa berkas di penyimpanan.');
    }

    let totalSize: number | null = null;
    const contentRange = res.headers.get('content-range');
    if (contentRange) {
      const match = /\/(\d+)$/.exec(contentRange.trim());
      if (match?.[1]) {
        totalSize = Number(match[1]);
      }
    } else {
      const contentLength = res.headers.get('content-length');
      if (contentLength && /^\d+$/.test(contentLength.trim())) {
        totalSize = Number(contentLength.trim());
      }
    }

    const buf = await res.arrayBuffer();
    const prefix = new Uint8Array(buf);
    if (totalSize === null && res.status === 200) {
      totalSize = prefix.byteLength;
    }
    return { prefix, totalSize };
  }
}
