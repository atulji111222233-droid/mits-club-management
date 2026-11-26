/* Supabase config. Publishable key frontend me rakhna safe hai (security RLS se hoti hai).
   KABHI bhi "secret" ya "service_role" key yahan mat daalna. */
window.SUPABASE_URL = 'https://ytajzkkgxtuezllaxqgt.supabase.co';
window.SUPABASE_KEY = 'sb_publishable_NAyjErV7MvGTo9akDzgRwA_5Yxhtf1p';
window.sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_KEY);
