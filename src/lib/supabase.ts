import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://hbmxdyseqabcztlaetsw.supabase.co';

export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhibXhkeXNlcWFiY3p0bGFldHN3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNDUwNzUsImV4cCI6MjExMTcyMTA3NX0.Oq9WrZ8RZIYfn2lg3oSifrY8peArPvu6vao2ZDL-Bso';

export const CERTIFICATES_BUCKET = 'certificados-equipos';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});
