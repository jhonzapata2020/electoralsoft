import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const rawKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

// Nunca usar una clave secreta (sb_secret_ / service_role) en el navegador.
const safeBrowserKey =
  typeof window !== 'undefined' && rawKey.startsWith('sb_secret_')
    ? ''
    : rawKey;

export const supabase = createClient(
  supabaseUrl || 'https://invalid.supabase.local',
  safeBrowserKey || 'missing_anon_key',
  {
    auth: {
      persistSession: false,
    },
  }
);
