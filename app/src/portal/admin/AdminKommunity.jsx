import { supabase, q, errText } from '../../lib/supabase.js';
import { useAsync } from '../../lib/useAsync.js';
import { toast } from '../../lib/toast.jsx';
import { LoadFailure, Badge, Btn, Card, Empty, IconBtn, PageHead, Skel, TrashBtn, confirm, regionName, timeAgo } from '../ui.jsx';
import { loadMembers } from '../pages/Messages.jsx';

export default function AdminKommunity() {
  const flags = useAsync(async () => {
    const rows = await q(supabase.from('kk_family_activity').select('user_id,flagged_at')
      .not('flagged_at', 'is', null).is('reviewed_at', null).order('flagged_at', { ascending: false }));
    const members = await loadMembers(rows.map((r) => r.user_id));
    return rows.map((r) => ({ ...r, name: members[r.user_id]?.full_name || 'Family account' }));
  }, []);
  const reviewed = async (row) => {
    const { error } = await supabase.from('kk_family_activity').update({ reviewed_at: new Date().toISOString() })
      .eq('user_id', row.user_id).eq('flagged_at', row.flagged_at);
    if (error) toast.error('Couldn’t mark as reviewed', errText(error));
    else flags.reload(true);
  };
  const { data, loading, error: loadError, reload } = useAsync(async () => {
    const posts = await q(supabase.from('kk_posts').select('*, kk_comments(count)').order('created_at', { ascending: false }).limit(300));
    return { posts, members: await loadMembers(posts.map((p) => p.author_id)) };
  }, []);
  const setStatus = async (p, status) => {
    const { error } = await supabase.from('kk_posts').update({ status }).eq('id', p.id);
    if (error) { toast.error('Couldn’t update', errText(error)); return; }
    await supabase.rpc('log_admin', { a: status === 'hidden' ? 'hide_kk' : 'restore_kk', tt: 'kommunity', tid: p.id, d: { title: p.title } });
    toast(status === 'hidden' ? 'Hidden from the Korner' : 'Restored'); reload(true);
  };
  const del = async (p) => {
    if (!(await confirm({ title: `Delete “${p.title}”?`, body: 'The item and its comments are removed. This can’t be undone.', confirm: 'Delete' }))) return;
    const { error } = await supabase.from('kk_posts').delete().eq('id', p.id);
    if (error) { toast.error('Couldn’t delete', errText(error)); return; }
    toast('Deleted'); reload(true);
  };
  if (loadError) return <LoadFailure retry={reload} />;
  return (
    <>
      <PageHead title="Kommunity Korner" sub="Supplies and equipment members share with each other. Hide anything that isn’t allowed (medication, sharps, anything for sale)." />
      {flags.error && <p role="alert">Couldn’t load activity flags. <button className="link-s" onClick={() => flags.reload()}>Try again</button></p>}
      {flags.data?.length > 0 && <Card title="Families with multiple posts in 10 minutes" icon="flag">
        {flags.data.map((f) => <div className="flex between flex-wrap" key={f.user_id}>
          <Btn variant="ghost" to={'/portal/admin/users/' + f.user_id}>{f.name}</Btn>
          <span className="small muted">{timeAgo(f.flagged_at)}</span>
          <Btn variant="ghost" onClick={() => reviewed(f)}>Mark reviewed</Btn>
        </div>)}
      </Card>}
      <Card flush>
        {loading ? <div style={{ padding: 18 }}><Skel h={48} n={4} /></div> : !data.posts.length ? <Empty icon="gift" title="Nothing shared yet" /> : (
          <div className="tbl-wrap"><table className="tbl stackable">
            <thead><tr><th>Item</th><th>Shared by</th><th>Region</th><th>Status</th><th className="num">Comments</th><th /></tr></thead>
            <tbody>{data.posts.map((p) => (
              <tr key={p.id}>
                <td className="first" style={{ maxWidth: 360 }}>
                  {p.status === 'hidden' ? (
                    <details><summary>{p.title}</summary><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{p.body}</p></details>
                  ) : (
                    <a className="trunc" style={{ display: 'block', textDecoration: 'underline' }} href={`/kommunity?post=${p.id}`}>
                      <strong>{p.title}</strong>
                    </a>
                  )}
                  <span className="small muted">{p.category} · {p.condition} · {timeAgo(p.created_at)}</span>
                </td>
                <td data-l="By">{data.members[p.author_id]?.full_name || '—'} {flags.data?.some((f) => f.user_id === p.author_id) && <Badge tone="warn" icon="flag">Review</Badge>}</td>
                <td data-l="Region">{regionName(p.region_key)}</td>
                <td data-l="Status"><Badge tone={p.status === 'hidden' ? 'danger' : p.status === 'claimed' ? 'line' : 'ok'}>{p.status}</Badge></td>
                <td data-l="Comments" className="num">{p.kk_comments?.[0]?.count ?? 0}</td>
                <td><div className="t-actions">
                  {p.status === 'hidden' ? <IconBtn icon="eye" size="sm" tone="success" label="Restore" onClick={() => setStatus(p, 'open')} /> : <IconBtn icon="eyeOff" size="sm" tone="danger" label="Hide" onClick={() => setStatus(p, 'hidden')} />}
                  <TrashBtn size="sm" label="Delete" tipPos="left" onClick={() => del(p)} />
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </>
  );
}
