// Signs a test client in WITHOUT a password, so the scripts keep working while Supabase's
// CAPTCHA protection (Cloudflare Turnstile) is on: the secret key makes a one-time sign-in
// link (no email is sent) and the client redeems it. Test scripts only, never the website.
export async function signInAs(admin, client, email) {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (error) throw new Error(email + ': ' + error.message);
  const { error: e2 } = await client.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'magiclink' });
  if (e2) throw new Error(email + ': ' + e2.message);
  return client;
}
