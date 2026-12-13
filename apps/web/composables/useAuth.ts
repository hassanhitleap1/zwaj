import type { SupabaseClient, User } from '@supabase/supabase-js';

let clientPromise: Promise<SupabaseClient> | null = null;

/** Supabase Auth in the browser. supabase-js is loaded only when first needed. */
export function useAuth() {
  const config = useRuntimeConfig();
  const user = useState<{ id: string; email: string } | null>('auth-user', () => null);
  const configured = Boolean(config.public.supabaseUrl && config.public.supabaseKey);
  const set = (u?: User | null) => { user.value = u ? { id: u.id, email: u.email || '' } : null; };

  function client() {
    if (import.meta.server) throw new Error('Auth runs in the browser only');
    if (!configured) throw new Error('Supabase is not configured');
    clientPromise ||= import('@supabase/supabase-js').then(({ createClient }) => {
      const c = createClient(String(config.public.supabaseUrl), String(config.public.supabaseKey));
      c.auth.onAuthStateChange((_event, session) => set(session?.user));
      return c;
    });
    return clientPromise;
  }
  /** Reads the stored session (refreshing it if expired). */
  async function session() {
    if (!configured) return null;
    const { data } = await (await client()).auth.getSession();
    set(data.session?.user);
    return data.session;
  }
  async function signOut() {
    await (await client()).auth.signOut();
    set(null);
    clearNuxtState('me');
  }
  return { user, configured, client, session, signOut };
}
