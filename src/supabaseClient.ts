import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

export function getBrowserSupabaseClient(
  supabaseUrl: string,
  supabasePublishableKey: string,
): SupabaseClient | null {
  const url = supabaseUrl.trim();
  const key = supabasePublishableKey.trim();
  if (!url.startsWith('https://') || !key) {
    return null;
  }
  const signature = `${url}|${key}`;
  if (!cachedClient || cachedSignature !== signature) {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    cachedSignature = signature;
  }
  return cachedClient;
}
