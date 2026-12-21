import { supabase } from '../../lib/supabase.js';

// Send the IDs rendered for review. Only the database may compare and decide.
export async function reviewDocuments(docs, decision) {
  const ids = docs.filter(d => d.status === 'pending').map(d => d.id);
  if (!ids.length) return { stale: true };
  const { error } = await supabase.rpc('admin_verify', { ...decision, p_expected_ids: ids });
  return { error, stale: error?.code === 'PT409' };
}
