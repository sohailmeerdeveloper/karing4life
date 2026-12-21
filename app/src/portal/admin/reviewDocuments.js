import { supabase } from '../../lib/supabase.js';

// The review RPC acts on every pending document for the member. Check that
// the reviewer actually saw the current set, including any new submissions.
export async function reviewDocuments(docs, decision) {
  const seen = new Set(docs.filter(d => d.status === 'pending').map(d => d.id));
  const { data, error } = await supabase.from('verification_documents')
    .select('id').eq('user_id', decision.uid).eq('status', 'pending');
  if (error) return { error };
  if (data.length !== seen.size || data.some(d => !seen.has(d.id))) {
    return { stale: true };
  }
  return supabase.rpc('admin_verify', decision);
}
