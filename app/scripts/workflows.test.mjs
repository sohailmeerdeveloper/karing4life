import { companyPatch } from '../src/portal/companyFields.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

// Isolated Postgres. Stub only the hosted Supabase services, never access the network.
test('multi-role marketplace workflows against the schema and migrations', async t => {
  const db = new PGlite({extensions:{pgcrypto}});
  t.after(() => db.close());
  const run = async sql => {
    try { await db.exec(sql); }
    catch(e) { throw Error(e.message + ' ' + (e.where || sql.slice(Math.max(0,Number(e.position)-45),Number(e.position)+90))); }
  };
  const val = async sql => Object.values((await db.query(sql)).rows[0])[0];
  await run(`create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage; create schema extensions; create schema vault;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb,raw_app_meta_data jsonb);
    grant usage on schema auth to authenticated, anon;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('qa.uid',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
    create table storage.objects(bucket_id text,name text);
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
    create table vault.secrets(name text,decrypted_secret text);
    create view vault.decrypted_secrets as select * from vault.secrets;
    create function vault.create_secret(text,text,text) returns void language sql as $$insert into vault.secrets values($2,$1)$$;`);
  await run(readFileSync('supabase/platform_schema.sql','utf8')
    .replace(/alter publication supabase_realtime add table [^;]+;/g,'null;')
    .replace('create extension if not exists supabase_vault with schema vault;', ''));
  for (const name of readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort()) {
    await run(readFileSync('supabase/migrations/'+name,'utf8'));
  }
  const ids = {};
  for (const role of ['family','caregiver','agency','socialworker','admin']) {
    ids[role] = randomUUID();
    await run(`insert into auth.users values ('${ids[role]}','${role}@example.invalid',now(),
      '{"role":"${role}","full_name":"Test ${role}","business_name":"QA","service_regions":["suffolk"]}','{}')`);
  }
  await run(`update profiles set roles='{admin}' where id='${ids.admin}'`);
  const as = role => run(`set role authenticated; set qa.uid='${ids[role]}'`);
  const post = role => val(`select create_post('{"as":"${role}","title":"Synthetic test post","body":"Synthetic fixture only","region_key":"suffolk","care_types":["companion"],"recipient":"Adult","duration":"Long-term"}')`);
  await as('family');
  const request = await post('family');
  await assert.rejects(post('family'), /once every/);
  await run(`insert into saved_caregivers(user_id,caregiver_id) values(auth.uid(),'${ids.caregiver}')`);
  const chat = await val(`select start_conversation('family','${ids.caregiver}','${request}','Test request')`);
  assert.equal(await val(`select used from contact_quotas where post_id='${request}'`),1);
  const listing = await val("insert into kk_posts(author_id,title,body) values(auth.uid(),'Test supplies','Test fixture description') returning id");
  await as('caregiver');
  assert.ok(await val("select trial_ends_at > now() from caregiver_profiles where user_id=auth.uid()"));
  await run(`insert into kk_comments(post_id,author_id,body) values('${listing}',auth.uid(),'Available?')`);
  assert.equal(await val(`select count(*)::int from kk_thread('${listing}')`),1);
  await run(`insert into messages(conversation_id,sender_id,body) values('${chat}',auth.uid(),'Test reply')`);
  assert.equal(await val(`select count(*)::int from conversation_messages('${chat}',null,10)`),2);
  await as('family');
  assert.equal(await val("select count(*)::int from notifications where kind='korner'"),1);
  await run(`insert into blocks(blocker_id,blocked_id) values(auth.uid(),'${ids.caregiver}')`);
  await assert.rejects(val(`select start_conversation('family','${ids.caregiver}','${request}','Blocked')`), /message this member/);
  await run(`delete from blocks where blocker_id=auth.uid();
    insert into reports(reporter_id,target_user_id,conversation_id,reason) values(auth.uid(),'${ids.caregiver}','${chat}','other')`);
  await as('agency');
  const agency = companyPatch({business_name:' QA ',about:'  ',ein:''});
  assert.equal(agency.ein,null);
  await db.query('update agency_profiles set business_name=$1, about=$2, ein=$3 where user_id=auth.uid()', [agency.business_name,agency.about,agency.ein]);
  assert.equal(await val('select about from agency_profiles where user_id=auth.uid()'),'');
  await assert.rejects(post('agency'), /Subscribe/);
  await as('admin');
  await run(`select admin_grant_region('${ids.agency}','agency','suffolk',true)`);
  await as('agency');
  const job = await post('agency');
  assert.ok(job);
  await run(`update posts set title='Edited QA job', status='closed' where id='${job}'`);
  assert.equal(await val(`select status from posts where id='${job}'`),'closed');
  await run(`delete from posts where id='${job}'`);
  assert.equal(await val(`select count(*)::int from posts where id='${job}'`),0);
  await as('socialworker');
  await assert.rejects(post('socialworker'), /Upload/);
  await run(`insert into verification_documents(user_id,doc_type,file_path) values(auth.uid(),'degree','test.pdf');
    update social_worker_profiles set verification='pending' where user_id=auth.uid()`);
  assert.ok(await post('socialworker'));
  const firstDoc = await val("select id from verification_documents where status='pending'");
  const review = (idsSeen, decision='verified') => val(`select admin_verify('${ids.socialworker}','socialworker','${decision}',
    array[${idsSeen.map(id => "'"+id+"'").join(',')}]::uuid[], 'QA unreadable')`);
  await assert.rejects(review([firstDoc]), /Admins only/);
  await as('admin');
  assert.equal(await val("select to_regprocedure('public.admin_verify(uuid,text,text,text)')"), null);
  await assert.rejects(review([]), /Documents changed/);
  await assert.rejects(review([firstDoc, firstDoc]), /Documents changed/);
  await review([firstDoc], 'rejected');
  await assert.rejects(review([firstDoc]), /Documents changed/);
  await as('socialworker');
  assert.equal(await val("select note from verification_documents where user_id=auth.uid() and status='rejected'"),'QA unreadable');
  const submit = `insert into verification_documents(user_id,doc_type,file_path) values(auth.uid(),'degree','replacement.pdf');
    update social_worker_profiles set verification='pending' where user_id=auth.uid()`;
  await run(submit);
  await run("delete from verification_documents where user_id=auth.uid() and status='pending'");
  assert.equal(await val("select verification from social_worker_profiles where user_id=auth.uid()"),'rejected');
  await run(submit);
  await as('admin');
  await run(`update reports set status='resolved' where conversation_id='${chat}';
    update kk_posts set status='hidden' where id='${listing}';
    select admin_add_contacts('${request}', 5)`);
  assert.equal(await val(`select extra from contact_quotas where post_id='${request}'`),5);
  assert.equal(await val("select status from reports limit 1"),'resolved');
  await as('caregiver');
  assert.equal(await val(`select count(*)::int from kk_thread('${listing}')`),0);
  await as('admin');
  const replacement = await val("select id from verification_documents where status='pending'");
  await assert.rejects(review([firstDoc]), /Documents changed/);
  await review([replacement]);
  await assert.rejects(review([replacement], 'rejected'), /Documents changed/);

  assert.equal(await val(`select verification from social_worker_profiles where user_id='${ids.socialworker}'`),'verified');
  assert.equal(await val(`select count(*)::int from admin_logs where target_id='${ids.socialworker}' and action in ('verify_verified','verify_rejected')`),2);
  await as('socialworker');
  assert.equal(await val("select count(*)::int from notifications where kind='verification'"),2);
  await run("delete from verification_documents where user_id=auth.uid() and status='pending'");
  assert.equal(await val("select count(*)::int from verification_documents where user_id=auth.uid() and status='approved'"),1);
  await as('family');
  await run(`update posts set title='Edited QA request', status='closed' where id='${request}'`);
  assert.equal(await val(`select status from posts where id='${request}'`),'closed');
  await run(`delete from posts where id='${request}'`);
  assert.equal(await val(`select count(*)::int from posts where id='${request}'`),0);
  await assert.rejects(post('family'), /once every/);
  await as('admin');
  await run(`select admin_delete_user('${ids.family}')`);
  assert.equal(await val(`select count(*)::int from posts where author_id='${ids.family}'`),0);

  await t.test('Google requires validated signup details before granting a role', async () => {
    assert.equal(await val("select to_regprocedure('public.complete_google_signup(text)')"), null);
    const examples = {
      family: {region_key:'suffolk', recipient:'Pediatric', duration:'Fill-in', care_types:['companion']},
      caregiver: {credential:'Companion caregiver', service_regions:['suffolk']},
      agency: {business_name:'Test Agency'},
      socialworker: {credential:'LCSW', organization:'Test Org'},
    };
    for (const [role, fields] of Object.entries(examples)) {
      const id = randomUUID();
      await run(`reset role; reset qa.uid;
        insert into auth.users values ('${id}','${id}@example.invalid',now(),'{}','{"provider":"google"}');
        set role authenticated; set qa.uid='${id}'`);
      const finish = (details, terms=true, type=role) => db.query(
        'select complete_google_signup($1,$2,$3)', [type, JSON.stringify(details), terms]);
      const valid = {full_name:'Google Test', ...fields};
      await assert.rejects(finish(valid,false), /terms/);
      await assert.rejects(finish({...valid,full_name:'   '}), /full name/);
      await assert.rejects(finish({full_name:'Test'}), /region|credential|business name/);
      await assert.rejects(finish(valid,true,'admin'), /account type/);
      assert.equal(await val('select count(*)::int from profiles where id=auth.uid()'),0);
      await finish(valid);
      assert.equal(await val('select roles[1] from profiles where id=auth.uid()'), role);
      await assert.rejects(finish(valid), /cannot be set up again/);
      if (role === 'family') {
        assert.equal(await val('select duration from family_profiles where user_id=auth.uid()'),'Fill-in');
        await run('update family_profiles set duration=null where user_id=auth.uid()');
        await assert.rejects(finish({...valid,...examples.agency},true,'agency'), /cannot be set up again/);
        await finish(valid);
        assert.equal(await val('select duration from family_profiles where user_id=auth.uid()'),'Fill-in');
      }
    }
  });
});
