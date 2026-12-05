import { supabase, q } from './supabase.js';

/* Message text is stored encrypted in the database (see supabase/security_and_scale.sql).
   Reading always goes through these two functions, which decrypt server-side for the two
   members of a conversation only. Sending is a normal insert: the database encrypts it.

   Until security_and_scale.sql has been run, the functions don't exist yet (PGRST202); then
   we read the old plain-text columns so the site keeps working during the switch-over. */
const missing = (e) => e?.code === 'PGRST202' || /Could not find the function/i.test(e?.message || '');

/** My conversations (optionally only those where I'm in `role`), newest first, preview decrypted. */
export async function listConversations(role = null, limit = 200) {
  const { data, error } = await supabase.rpc('my_conversations', { p_role: role, p_limit: limit });
  if (!error) return data;
  if (!missing(error)) throw error;
  const { data: { user } } = await supabase.auth.getUser();
  const me = user?.id;
  const all = await q(supabase.from('conversations').select('*').or(`user_a.eq.${me},user_b.eq.${me}`).order('last_message_at', { ascending: false }).limit(500));
  return all.filter((c) => !role || (c.user_a === me ? c.role_a : c.role_b) === role).slice(0, limit);
}

/** Messages of one conversation, oldest first. `after`: only messages newer than this timestamp. */
export async function threadMessages(convId, after = null) {
  const { data, error } = await supabase.rpc('conversation_messages', { p_conv: convId, p_after: after });
  if (!error) return data;
  if (!missing(error)) throw error;
  let qy = supabase.from('messages').select('*').eq('conversation_id', convId).order('created_at').limit(500);
  if (after) qy = qy.gt('created_at', after);
  return q(qy);
}
