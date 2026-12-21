import { money } from '../data/data.js';
import { useSettings } from '../lib/settings.jsx';
import { useEffect, useRef, useState } from 'react';
import { useTitle, useQuery } from '../lib/hooks.js';
import { SignupCredential } from '../components/CredentialOptions.jsx';
import { RegionChips, RegionOptions, Icon } from '../components/bits.jsx';
import { PwToggle } from '../components/PwToggle.jsx';
import { getRoleCopy, R, CARE } from '../data/data.js';
import { toast } from '../lib/toast.jsx';
import { useNavigate } from 'react-router-dom';
import { supabase, errText } from '../lib/supabase.js';
import { captcha } from '../lib/captcha.js';
import { PRELAUNCH } from '../lib/config.js';
import { openPrelaunch } from '../lib/prelaunch.js';
import { GoogleButton } from '../components/GoogleButton.jsx';
import { useAuth } from '../lib/auth.jsx';

const MISSING = { jName: 'Enter your full name.', jEmail: 'Enter your email address.', jPw: 'Choose a password.', fCity: 'Enter the town or city.', fZip: 'Enter the ZIP code.',
  fReg: 'Choose the region where care is needed.', aBiz: 'Enter the business name.', aEin: 'Enter your EIN.', gCred: 'Choose your primary credential.', aWeb: 'Enter your website.', aContact: 'Enter the business contact’s name.',
  jTerms: 'Please accept the Terms of Service and Privacy Policy.' };
/** The message to show under a field, or '' when it's fine. */
function fieldError(el) {
  const v = (el.value || '').trim();
  if (el.type === 'checkbox') return el.required && !el.checked ? MISSING[el.id] || 'Please tick this box.' : '';
  if (el.required && !v) return MISSING[el.id] || 'This field is required.';
  if (!v) return '';
  if (el.id === 'jPw' && (el.value.length < 8 || !(/[A-Za-z]/.test(el.value) && /\d/.test(el.value)))) return 'Use at least 8 characters, with letters and numbers.';
  if (el.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'That doesn’t look like an email address.';
  if (el.id === 'fZip' && !/^\d{5}$/.test(v)) return 'Enter a 5-digit ZIP code.';
  if (el.id === 'aEin' && !/^\d{2}-?\d{7}$/.test(v)) return 'Use the 9-digit format 12-3456789.';
  if (el.type === 'url' && !el.checkValidity()) return 'Enter the full address, like https://example.com.';
  return el.checkValidity() ? '' : 'Please check this field.';
}
/** Inline error under a field; screen readers hear it through aria-describedby. */
const FieldErr = ({ id, errs }) => (errs[id] ? <div className="field-err" id={id + '-err'}>{errs[id]}</div> : null);

const NEXT = { socialworker: 'Next you’ll upload your degree or license.', family: 'Next you’ll write your first care request.', caregiver: 'Next you’ll upload your license or ID for review.', agency: 'Next we’ll review your EIN, website and contact.' };

export default function JoinPage() {
  const settings = useSettings();
  useTitle('Join · Karing4Life');
  const params = useQuery();
  const [role, setRole] = useState('family');
  const [formKey, setFormKey] = useState(0);
  const formRef = useRef(null);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const { user, ready } = useAuth();
  // signed-in members already have an account: send them to their portal, keeping a search
  // that came from the home page (/join?role=family&care=…&region=…) as portal search filters
  const { roles, profile } = useAuth();
  useEffect(() => {
    if (!ready || !user || !profile) return;
    const want = params.role === 'agency' ? 'agency' : params.role === 'family' ? 'family' : null;
    const q = new URLSearchParams(); if (params.care) q.set('care', params.care); if (params.region) q.set('region', params.region);
    navigate(want && roles.includes(want) && q.toString() ? `/portal/${want}/find?${q}` : '/portal', { replace: true });
  }, [ready, user, profile, roles, params.role, params.care, params.region, navigate]);
  useEffect(() => { if (Object.hasOwn(NEXT, params.role)) setRole(params.role); setFormKey((k) => k + 1); }, [params.role, params.region, params.care]);
  // Sign-up is closed before launch: every Join link opens the "Launching soon" popup right away (QA R5 F1)
  useEffect(() => {
    if (!PRELAUNCH || !ready || user) return;
    const t = setTimeout(() => openPrelaunch('signup'), 150);
    return () => clearTimeout(t);
  }, [ready, user, params.role]);
  const regions = (params.region || '').split(',').filter(k => Object.hasOwn(R, k));
  const region = regions[0] || '';
  const care = (params.care || '').split(',');
  const copy = getRoleCopy(settings)[role];
  const [errs, setErrs] = useState({});
  useEffect(() => setErrs({}), [formKey, role]);
  // a field's message goes away as soon as it's edited
  const onInput = (e) => {
    const el = e.target;
    if (!el.id || !errs[el.id]) return;
    el.removeAttribute('aria-invalid');
    setErrs((x) => { const n = { ...x }; delete n[el.id]; return n; });
  };
  const onSubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = Array.from(form.querySelectorAll('input[id],select[id],textarea[id]'));
    const found = {};
    fields.forEach((i) => {
      const m = fieldError(i);
      if (m) { found[i.id] = m; i.setAttribute('aria-invalid', 'true'); i.setAttribute('aria-describedby', i.id + '-err'); }
      else { i.removeAttribute('aria-invalid'); i.removeAttribute('aria-describedby'); }
    });
    setErrs(found);
    const bad = fields.filter((i) => found[i.id]);
    if (bad.length) {
      const first = bad[0];
      if (first.id === 'gCred' && !first.getClientRects().length) form.querySelector('#credential-trigger').focus();
      else first.focus();
      return;
    }
    const val = (id) => form.querySelector('#' + id)?.value?.trim() || '';
    if (PRELAUNCH) { openPrelaunch('signup', val('jEmail')); return; }
    const fieldsData = new FormData(form);
    const metadata = { role, full_name: val('jName') };
    if (role === 'family') Object.assign(metadata, {
      care_types: fieldsData.getAll('fCare'), region_key: val('fReg'),
      recipient: val('fRecip'), duration: val('fDur'),
    });
    if (role === 'caregiver') Object.assign(metadata, { credential: val('gCred'), service_regions: fieldsData.getAll('greg') });
    if (role === 'agency') metadata.business_name = val('aBiz');
    if (role === 'socialworker') Object.assign(metadata, { credential: val('sCred'), organization: val('sOrg') });
    const email = val('jEmail'), password = form.querySelector('#jPw').value;
    setBusy(true);
    let cap;
    try { cap = await captcha(); } catch (err) { setBusy(false); toast.error('Couldn’t create your account', err.message); return; }
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: { ...cap, emailRedirectTo: window.location.origin + '/portal', data: metadata },
    });
    setBusy(false);
    if (error) { toast.error('Couldn’t create your account', /database error saving new user/i.test(error.message) ? 'If your account was recently deleted, you must wait seven days from deletion before registering again. Check your deletion email for the date or contact info@karing4life.com.' : errText(error)); return; }
    if (data.session) { toast('Account created', NEXT[role]); navigate('/portal/' + role + '/onboarding'); }
    else toast('Check your email', 'If this is a new account, follow the confirmation link. Already registered? Sign in or reset your password.', 'confirmation');
    form.reset();
    setFormKey(key => key + 1);
  };
  return (
    <>
    <section className="auth-wrap flow">
      <div className="container">
        <div className="section-head" style={{ marginBottom: '32px' }}>
          <div className="sh-main">
            <span className="eyebrow">Join Karing4Life</span>
            <h1 style={{ fontSize: 'clamp(34px,4vw,48px)' }}>Create your <span className="serif" style={{ color: 'var(--olive)' }}>profile.</span></h1>
            <p className="lead" style={{ marginTop: '16px' }}>About two minutes. Pick who you are and the form adapts.</p>
          </div>
        </div>
        <fieldset className="role-picker" disabled={busy} style={{ border: '0', padding: '0', margin: '0' }}>
          <legend className="sr-only">I am joining as</legend>
          <label className="role-opt">
            <input type="radio" name="role" value="family" checked={role === 'family'} onChange={() => setRole('family')} />
            <span className="ro-card">
              <span className="icon-circle"><svg className="i" aria-hidden="true"><use href="#i-heart" /></svg></span>
              <span><strong>Family</strong><span>Find care for someone you love. Free.</span></span>
              <span className="ro-radio" aria-hidden="true" />
            </span>
          </label>
          <label className="role-opt">
            <input type="radio" name="role" value="socialworker" checked={role === 'socialworker'} onChange={() => setRole('socialworker')} />
            <span className="ro-card">
              <span className="icon-circle"><svg className="i" aria-hidden="true"><use href="#i-users" /></svg></span>
              <span><strong>Social worker</strong><span>MSW or LCSW finding care for families. Free.</span></span>
              <span className="ro-radio" aria-hidden="true" />
            </span>
          </label>
          <label className="role-opt">
            <input type="radio" name="role" value="caregiver" checked={role === 'caregiver'} onChange={() => setRole('caregiver')} />
            <span className="ro-card">
              <span className="icon-circle"><svg className="i" aria-hidden="true"><use href="#i-steth" /></svg></span>
              <span><strong>Nurse or caregiver</strong><span>Get found by families. {settings.caregiver_trial_days} days free.</span></span>
              <span className="ro-radio" aria-hidden="true" />
            </span>
          </label>
          <label className="role-opt">
            <input type="radio" name="role" value="agency" checked={role === 'agency'} onChange={() => setRole('agency')} />
            <span className="ro-card">
              <span className="icon-circle"><svg className="i" aria-hidden="true"><use href="#i-building" /></svg></span>
              <span><strong>Agency or facility</strong><span>Post jobs and recruit. {money(settings.agency_region_price)} / region.</span></span>
              <span className="ro-radio" aria-hidden="true" />
            </span>
          </label>
        </fieldset>
        <div className="join-grid">
          <form className="join-form" id="joinForm" noValidate key={formKey} ref={formRef} onSubmit={onSubmit} onInput={onInput} onChange={onInput}>
            <h2 id="joinTitle">{copy.title}</h2>
            <p className="jf-sub" id="joinSub">{copy.sub}</p>
            <GoogleButton role={role} />
            <div className="form-grid">
              <div className="field"><label htmlFor="jName">Full name</label><input className="input" id="jName" autoComplete="name" required /><FieldErr id="jName" errs={errs} /></div>
              <div className="field"><label htmlFor="jEmail">Email</label><input className="input" id="jEmail" type="email" autoComplete="email" required /><FieldErr id="jEmail" errs={errs} /></div>
              <div className="field full">
                <label htmlFor="jPw">Password</label>
                <div className="pw-wrap">
                  <input className="input" id="jPw" type="password" autoComplete="new-password" minLength="8" required />
                  <PwToggle target="jPw" />
                </div>
                {errs.jPw ? <FieldErr id="jPw" errs={errs} /> : <div className="hint">At least 8 characters, with letters and numbers.</div>}
              </div>
              {role === 'family' && (
              <div className="role-fields active" data-role="family">
                <div className="fieldset-title">Where care is needed</div>
                <div className="field full">
                  <label htmlFor="fAddr">Street address <span className="muted" style={{ fontWeight: '500' }}>(optional)</span></label>
                  <input className="input" id="fAddr" autoComplete="street-address" />
                  <div className="hint"><svg className="i" aria-hidden="true"><use href="#i-lock" /></svg>Private. Used only to place your request in the right region. Never shown to anyone.</div>
                </div>
                <div className="field"><label htmlFor="fCity">Town or city</label><input className="input" id="fCity" required autoComplete="address-level2" /><FieldErr id="fCity" errs={errs} /></div>
                <div className="field">
                  <label htmlFor="fZip">ZIP code</label>
                  <input className="input" id="fZip" required inputMode="numeric" autoComplete="postal-code" maxLength="5" pattern="[0-9]{5}" /><FieldErr id="fZip" errs={errs} />
                </div>
                <div className="field full"><label htmlFor="fReg">Region</label><select className="select" id="fReg" required defaultValue={region}><RegionOptions any="Select a region" /></select><FieldErr id="fReg" errs={errs} /></div>
                <div className="field full signup-care">
                  <span className="label">Care needed</span>
                  <div className="hint">Choose as many types of care as you need.</div>
                  {['skilled', 'nonskilled'].map((group) => (
                    <div key={group}>
                      <div id={'care-' + group} className="hint">{group === 'skilled' ? 'Skilled care' : 'Non-skilled care'}</div>
                      <div className="check-chips" role="group" aria-labelledby={'care-' + group}>
                        {CARE.filter((c) => c.g === group).map((c) => (
                          <label key={c.key} className="chk-chip">
                            <input type="checkbox" name="fCare" value={c.key} defaultChecked={care.includes(c.key)} />
                            <span>{c.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="field">
                  <label htmlFor="fRecip">Care recipient</label>
                  <select className="select" id="fRecip"><option>Adult</option><option>Pediatric</option></select>
                </div>
                <div className="field">
                  <label htmlFor="fDur">Duration</label>
                  <select className="select" id="fDur"><option>Long-term</option><option value="Short-term">Short-term (up to a few months)</option><option value="Fill-in">Fill-in (a shift or a few days)</option></select>
                </div>
              </div>
              )}
              {role === 'socialworker' && (
              <div className="role-fields active" data-role="socialworker">
                <div className="fieldset-title">Your credential</div>
                <div className="field">
                  <label htmlFor="sCred">Credential</label>
                  <select className="select" id="sCred" defaultValue="MSW">
                    <option value="MSW">MSW (Master of Social Work)</option>
                    <option value="LCSW">LCSW (Licensed Clinical Social Worker)</option>
                  </select>
                </div>
                <div className="field"><label htmlFor="sOrg">Organization <span className="muted" style={{ fontWeight: '500' }}>(optional)</span></label><input className="input" id="sOrg" autoComplete="organization" maxLength="140" /></div>
                <div className="field full">
                  <div className="hint"><svg className="i" aria-hidden="true"><use href="#i-file" /></svg>After sign-up you’ll upload a copy of your college degree (MSW) or your license to practice (LCSW). You can post and contact caregivers once it’s uploaded.</div>
                </div>
              </div>
              )}
              {role === 'caregiver' && (
              <div className="role-fields active" data-role="caregiver">
                <div className="fieldset-title">Credentials</div>
                <div className="field">
                  <label id="credential-label" htmlFor="gCred">Primary credential</label>
                  <SignupCredential />
                  <FieldErr id="gCred" errs={errs} />
                </div>
                <div className="field">
                  <label htmlFor="gLic">License number <span className="muted" style={{ fontWeight: '500' }}>(if licensed)</span></label>
                  <input className="input" id="gLic" />
                  <div className="hint"><svg className="i" aria-hidden="true"><use href="#i-file" /></svg>You'll upload a copy, or a government ID, after sign-up.</div>
                </div>
                <div className="field"><label htmlFor="gRate">Hourly rate (from)</label><input className="input" id="gRate" inputMode="decimal" placeholder="$28" /></div>
                <div className="field">
                  <label htmlFor="gStatus">Status</label>
                  <select className="select" id="gStatus"><option>Available: open for regular work</option><option>Fill-in: shifts or a few days</option></select>
                </div>
                <div className="field full">
                  <span className="label" id="gRegLbl">Regions you serve</span>
                  <div className="check-chips" role="group" aria-labelledby="gRegLbl"><RegionChips prefix="g" selected={regions} /></div>
                  <div className="hint"><svg className="i" aria-hidden="true"><use href="#i-sparkle" /></svg>Your chosen regions are free for your first {settings.caregiver_trial_days} days. Then {money(settings.caregiver_region_price)} a month per region.</div>
                </div>
              </div>
              )}
              {role === 'agency' && (
              <div className="role-fields active" data-role="agency">
                <div className="fieldset-title">Business details</div>
                <div className="field full"><label htmlFor="aBiz">Business name</label><input className="input" id="aBiz" required autoComplete="organization" /><FieldErr id="aBiz" errs={errs} /></div>
                <div className="field"><label htmlFor="aEin">EIN</label><input className="input" id="aEin" required placeholder="12-3456789" inputMode="numeric" /><FieldErr id="aEin" errs={errs} /></div>
                <div className="field"><label htmlFor="aWeb">Website</label><input className="input" id="aWeb" required type="url" placeholder="https://" /><FieldErr id="aWeb" errs={errs} /></div>
                <div className="field"><label htmlFor="aContact">Business contact name</label><input className="input" id="aContact" required /><FieldErr id="aContact" errs={errs} /></div>
                <div className="field">
                  <label htmlFor="aType">Type</label>
                  <select className="select" id="aType">
                    <option>Home care agency</option>
                    <option>Nursing home</option>
                    <option>Assisted living facility</option>
                    <option>Hospital or clinic</option>
                    <option>Other facility</option>
                  </select>
                </div>
                <div className="field full">
                  <span className="label" id="aRegLbl">Regions you hire in</span>
                  <div className="check-chips" role="group" aria-labelledby="aRegLbl"><RegionChips prefix="a" selected={regions} /></div>
                  <div className="hint"><svg className="i" aria-hidden="true"><use href="#i-info" /></svg>{money(settings.agency_region_price)} a month per region. Agency accounts can't see family requests.</div>
                </div>
              </div>
              )}
              <div className="full" style={{ marginTop: '8px' }}>
                <label className="check">
                  <input type="checkbox" id="jTerms" required />
                  <span>I agree to the <a href="/terms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>.</span>
                </label>
                <FieldErr id="jTerms" errs={errs} />
              </div>
              {Object.keys(errs).length > 0 && <p className="form-err full" role="alert">{Object.keys(errs).length === 1 ? 'One field needs attention.' : Object.keys(errs).length + ' fields need attention.'} Check the messages above.</p>}
              <div className="full" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', marginTop: '8px' }}>
                <span className="small muted">Already have an account? <a href="/signin" style={{ fontWeight: '700' }}>Sign in</a></span>
                <button className="btn btn-accent btn-lg" type="submit" id="joinSubmit" disabled={busy}>{busy ? 'Creating…' : copy.btn}</button>
              </div>
            </div>
          </form>
          <aside className="join-aside">
            {/* static, authored markup */}
            <div className="aside-card dark" dangerouslySetInnerHTML={{ __html: copy.aside }} />
            <div className="aside-card">
              <h3>Your privacy</h3>
              <ul>
                <li><svg className="i" aria-hidden="true"><use href="#i-lock" /></svg>No phone numbers or addresses are ever published.</li>
                <li><svg className="i" aria-hidden="true"><use href="#i-msg" /></svg>First contact always happens in private messages.</li>
                <li><svg className="i" aria-hidden="true"><use href="#i-shield" /></svg>IDs and licenses are seen only by our team.</li>
              </ul>
            </div>
          </aside>
        </div>
      </div>
    </section>
    </>
  );
}
