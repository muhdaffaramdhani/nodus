import type { SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

/**
 * Membuat atau mengembalikan klien Supabase Auth secara dinamis hanya saat APP_MODE=hosted.
 */
export async function getHostedSupabaseClient(
  supabaseUrl: string,
  supabaseAnonKey: string,
): Promise<SupabaseClient> {
  const nextKey = `${supabaseUrl}|${supabaseAnonKey}`;
  if (cachedClient && cachedKey === nextKey) {
    return cachedClient;
  }

  const { createClient } = await import('@supabase/supabase-js');
  cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      flowType: 'pkce',
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
  });
  cachedKey = nextKey;
  return cachedClient;
}
