import type { AppEnv } from '../config/env.js';

export interface SupabaseUserMaps {
  userIdToEmail: Map<string, string>;
  emailToUserId: Map<string, string>;
}

/**
 * Mengambil peta user_id <-> email dari Supabase Auth Admin API di mode hosted.
 * Gagal secara aman (mengembalikan peta kosong) agar endpoint admin tidak terhenti.
 */
export async function fetchSupabaseAdminUserMaps(env: AppEnv): Promise<SupabaseUserMaps> {
  const userIdToEmail = new Map<string, string>();
  const emailToUserId = new Map<string, string>();

  if (env.APP_MODE !== 'hosted' || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return { userIdToEmail, emailToUserId };
  }

  try {
    const baseUrl = env.SUPABASE_URL.replace(/\/+$/, '');
    const res = await fetch(`${baseUrl}/auth/v1/admin/users?per_page=1000`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      },
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return { userIdToEmail, emailToUserId };
    }

    const body = (await res.json()) as {
      users?: Array<{ id?: unknown; email?: unknown }>;
    };

    if (Array.isArray(body.users)) {
      for (const u of body.users) {
        if (typeof u.id === 'string' && typeof u.email === 'string') {
          const email = u.email.trim().toLowerCase();
          if (email) {
            userIdToEmail.set(u.id, email);
            emailToUserId.set(email, u.id);
          }
        }
      }
    }
  } catch {
    // Abaikan kesalahan jaringan agar ringkasan pemakaian tetap dapat ditampilkan
  }

  return { userIdToEmail, emailToUserId };
}
