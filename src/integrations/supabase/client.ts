import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const supabase = url && publishableKey ? createClient(url, publishableKey) : null;

export function createAccountClient(userId: string) {
  const auth = supabase?.auth;
  if (!auth) throw new Error('A sincronização está indisponível neste ambiente.');
  return createClient(url, publishableKey, {
    async accessToken() {
      const { data: { session }, error } = await auth.getSession();
      if (error || session?.user.id !== userId || !session.access_token) {
        throw new Error('A sessão deste espaço foi encerrada.');
      }
      return session.access_token;
    },
  });
}
