import { companyPatch } from '../src/portal/companyFields.js';
// Opt in explicitly. Only provision synthetic users and clean up IDs returned by this run.
// Never reuse existing testers, send mail, create public posts or give a test user admin.
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { signInAs } from './_signin.mjs';

if (!process.argv.includes('--temporary-accounts')) throw Error('Requires --temporary-accounts');
const { VITE_SUPABASE_URL: url, SUPABASE_SECRET_KEY: secret, VITE_SUPABASE_PUBLISHABLE_KEY: key } = process.env;
const client = k => createClient(url,k,{auth:{persistSession:false,autoRefreshToken:false}});
const admin = client(secret);
const tables = {family:'family_profiles', caregiver:'caregiver_profiles', agency:'agency_profiles', socialworker:'social_worker_profiles'};
async function ok(promise) {
  const { data, error } = await promise;
  if (error) throw Error(error.message);
  return data;
}
const batch = randomUUID();
const created = [];
let failed = false;
try {
  for (const [role, table] of Object.entries(tables)) {
    const email = 'audit-' + role + '-' + batch + '@qa.karing4life.com';
    const create = () => admin.auth.admin.createUser({email, email_confirm:true, user_metadata:{
      role, full_name:'QA temporary test',business_name:'QA temporary agency',
      region_key:'suffolk',service_regions:['suffolk','brooklyn'], care_types:['rn'], credential:role==='socialworker'?'LCSW':'RN'
    }});
    try {
      const {user} = await ok(create());
      created.push({id:user.id,email,create});
      const id = user.id;
      const c = await signInAs(admin, client(key), email);
      assert.equal((await ok(c.auth.getUser())).user.id,id);
      const own = () => c.from('profiles').select('roles,town').eq('id',id).single();
      assert.deepEqual((await ok(own())).roles,[role]);
      assert.equal(await ok(c.rpc('is_admin')),false);
      const details = await ok(c.from(table).select('*').eq('user_id',id).single());
      if (role==='caregiver') assert.deepEqual(details.service_regions.sort(),['brooklyn','suffolk']);
      if (role==='family') assert.deepEqual(details.care_types,['rn']);
      if (role==='socialworker') assert.equal(details.credential,'LCSW');
      await ok(c.from('profiles').update({town:'QA Test'}).eq('id',id));
      assert.equal((await ok(own())).town,'QA Test');
      for (const name of ['payments','region_subscriptions','verification_documents','saved_caregivers']) {
        assert.deepEqual(await ok(c.from(name).select('user_id').eq('user_id',id)),[]);
      }
      // Read back role-specific setup values, including fields collected only after sign-in.
      const patch = {
        agency: companyPatch({business_name:'QA agency',about:'',website:'https://example.invalid', contact_name:'QA business contact', agency_type:'Hospital or clinic'}),
        caregiver: {rate_min:28, availability:'available', license_number:'QA TEST'},
        family: {zip:'11772',address:'Synthetic QA address'},
        socialworker: {organization:'Synthetic QA organization'}
      }[role];
      const saved = await ok(c.from(table).update(patch).eq('user_id',id).select(Object.keys(patch).join(',')).single());
      assert.deepEqual(saved, patch);
      const files = c.storage.from('verification');
      const path = id + '/audit.png';
      const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
      await ok(files.upload(path,pixel,{contentType:'image/png'}));
      try {
        const downloaded = await ok(files.download(path));
        assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),pixel);
      } finally {
        await ok(files.remove([path]));
      }
      const notes = c.from('notifications');
      const note = await ok(notes.select('id').eq('user_id',id).eq('kind','welcome').single());
      assert.ok((await ok(c.from('notifications').update({read_at:new Date().toISOString()}).eq('id',note.id).select('read_at').single())).read_at);
      const pending = () => ok(c.from('deletion_requests').select('processing').eq('user_id',id));
      await ok(c.rpc('set_deletion_request',{withdraw:false}));
      assert.deepEqual(await pending(),[{processing:false}]);
      await ok(c.rpc('set_deletion_request',{withdraw:true}));
      assert.deepEqual(await pending(),[]);
      await ok(c.auth.signOut({scope:'local'}));
      console.log(role, 'PASS role, signup metadata, session, profile edits, private file round trip, account tables, notification, deletion request and withdrawal');
    } catch(e) { failed=true; console.error(role, e.message.slice(0,210)); }
  }
} finally {
  for (const {id,email,create} of created) {
    try {
      assert.equal((await ok(admin.auth.admin.getUserById(id))).user.email,email);
      const folder = admin.storage.from('verification');
      const files = await ok(folder.list(id));
      if (files.some(f => f.name==='audit.png')) await ok(folder.remove([id+'/audit.png']));
      await ok(admin.auth.admin.deleteUser(id));
      assert.deepEqual(await ok(admin.from('profiles').select('id').eq('id',id)),[]);
      const retry = await create();
      if (retry.data?.user) {
        await ok(admin.auth.admin.deleteUser(retry.data.user.id));
        throw Error('Unexpected registration during hold');
      }
      assert.match(retry.error?.message || '', /database error creating new user|temporarily unavailable|database error saving new user/i);
      console.log('Temporary account cleaned up, immediate registration refused');
    } catch(e) { failed=true; console.error('Check cleanup',id,e.message.slice(0,160)); }
  }
}
if(failed) process.exitCode=1;
