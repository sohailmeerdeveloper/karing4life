import { lazy, Suspense, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth, justSignedOut } from '../lib/auth.jsx';
import { ROLE_META } from './nav.js';
import { errText, supabase } from '../lib/supabase.js';
import { PortalProvider } from './context.jsx';
import PortalLayout from './PortalLayout.jsx';
import { Btn } from './ui.jsx';
import Boot from '../components/Boot.jsx';
import './portal.css';

const L = (f) => lazy(f);
const P = {
  Messages: L(() => import('./pages/Messages.jsx')),
  Notifications: L(() => import('./pages/Notifications.jsx')),
  Settings: L(() => import('./pages/Settings.jsx')),
  Help: L(() => import('./pages/Help.jsx')),
  Verification: L(() => import('./pages/Verification.jsx')),
  Billing: L(() => import('./pages/Billing.jsx')),
  Onboarding: L(() => import('./pages/Onboarding.jsx')),
  CgHome: L(() => import('./pages/CaregiverHome.jsx')),
  CgProfile: L(() => import('./pages/CaregiverProfile.jsx')),
  Regions: L(() => import('./pages/Regions.jsx')),
  Feed: L(() => import('./pages/PostFeed.jsx')),
  PostView: L(() => import('./pages/PostView.jsx')),
  FamHome: L(() => import('./pages/FamilyHome.jsx')),
  MyPosts: L(() => import('./pages/MyPosts.jsx')),
  PostEditor: L(() => import('./pages/PostEditor.jsx')),
  Find: L(() => import('./pages/FindCaregivers.jsx')),
  CgView: L(() => import('./pages/CaregiverView.jsx')),
  AgHome: L(() => import('./pages/AgencyHome.jsx')),
  Company: L(() => import('./pages/Company.jsx')),
  AdHome: L(() => import('./admin/AdminHome.jsx')),
  AdUsers: L(() => import('./admin/Users.jsx')),
  AdUser: L(() => import('./admin/UserDetail.jsx')),
  AdQueue: L(() => import('./admin/VerifyQueue.jsx')),
  AdPosts: L(() => import('./admin/AdminPosts.jsx')),
  AdReports: L(() => import('./admin/Reports.jsx')),
  AdRevenue: L(() => import('./admin/Revenue.jsx')),
  AdCatalog: L(() => import('./admin/Catalog.jsx')),
  AdKK: L(() => import('./admin/AdminKommunity.jsx')),
  AdLogs: L(() => import('./admin/Logs.jsx')),
  AdPlatform: L(() => import('./admin/Platform.jsx')),
  AdInbox: L(() => import('./admin/Inbox.jsx')),
};

const shared = (
  <>
    <Route path="messages" element={<P.Messages />} />
    <Route path="messages/:id" element={<P.Messages />} />
    <Route path="notifications" element={<P.Notifications />} />
    <Route path="settings" element={<P.Settings />} />
    <Route path="help" element={<P.Help />} />
  </>
);

const REQUESTER = (<>
    <Route index element={<P.FamHome />} />
    <Route path="onboarding" element={<P.Onboarding />} />
    <Route path="requests" element={<P.MyPosts />} />
    <Route path="requests/new" element={<P.PostEditor />} />
    <Route path="requests/:id" element={<P.PostView />} />
    <Route path="requests/:id/edit" element={<P.PostEditor />} />
    <Route path="find" element={<P.Find />} />
    <Route path="saved" element={<P.Find saved />} />
    <Route path="caregivers/:id" element={<P.CgView />} />
    <Route path="verification" element={<P.Verification />} />
    <Route path="billing" element={<P.Billing />} />
    {shared}
  </>);

const ROUTES = {
  caregiver: (<>
    <Route index element={<P.CgHome />} />
    <Route path="onboarding" element={<P.Onboarding />} />
    <Route path="profile" element={<P.CgProfile />} />
    <Route path="regions" element={<P.Regions />} />
    <Route path="posts" element={<P.Feed />} />
    <Route path="find" element={<Navigate to="/portal/caregiver/posts" replace />} />
    <Route path="posts/:id" element={<P.PostView />} />
    <Route path="verification" element={<P.Verification />} />
    <Route path="billing" element={<P.Billing />} />
    {shared}
  </>),
  family: REQUESTER,
  socialworker: REQUESTER,
  agency: (<>
    <Route index element={<P.AgHome />} />
    <Route path="onboarding" element={<P.Onboarding />} />
    <Route path="jobs" element={<P.MyPosts />} />
    <Route path="jobs/new" element={<P.PostEditor />} />
    <Route path="jobs/:id" element={<P.PostView />} />
    <Route path="jobs/:id/edit" element={<P.PostEditor />} />
    <Route path="find" element={<P.Find />} />
    <Route path="saved" element={<P.Find saved />} />
    <Route path="caregivers/:id" element={<P.CgView />} />
    <Route path="company" element={<P.Company />} />
    <Route path="regions" element={<P.Regions />} />
    <Route path="verification" element={<P.Verification />} />
    <Route path="billing" element={<P.Billing />} />
    {shared}
  </>),
  admin: (<>
    <Route index element={<P.AdHome />} />
    <Route path="users" element={<P.AdUsers />} />
    <Route path="users/:id" element={<P.AdUser />} />
    <Route path="verification" element={<P.AdQueue />} />
    <Route path="posts" element={<P.AdPosts />} />
    <Route path="reports" element={<P.AdReports />} />
    <Route path="revenue" element={<P.AdRevenue />} />
    <Route path="catalog" element={<P.AdCatalog />} />
    <Route path="kommunity" element={<P.AdKK />} />
    <Route path="logs" element={<P.AdLogs />} />
    <Route path="platform" element={<P.AdPlatform />} />
    <Route path="inbox" element={<P.AdInbox />} />
    {shared}
  </>),
};

function RolePortal() {
  const { role } = useParams();
  const { roles, user } = useAuth();
  if (!ROUTES[role] || !roles.includes(role)) return <Navigate to="/portal" replace />;
  return (
    <PortalProvider key={user.id + role} role={role}>
      <Routes>
        <Route element={<PortalLayout />}>
          {ROUTES[role]}
          <Route path="*" element={<Navigate to={'/portal/' + role} replace />} />
        </Route>
      </Routes>
    </PortalProvider>
  );
}

function Home() {
  const { roles, user } = useAuth();
  let last = null;
  try { last = localStorage.getItem('k4l-role-' + user?.id); } catch { /* */ }   // per account (QA R5 F6)
  const r = roles.includes(last) ? last : roles.includes('admin') ? 'admin' : roles[0];
  return <Navigate to={'/portal/' + r} replace />;
}

// A Google identity can belong to any portal. Confirm the role exactly once.
function GoogleSetup() {
  const { refresh, signOut } = useAuth();
  const navigate = useNavigate();
  const requested = new URLSearchParams(useLocation().search).get('signup');
  const roles = ['family', 'caregiver', 'socialworker', 'agency'];
  const [role, setRole] = useState(roles.includes(requested) ? requested : '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const finish = async (event) => {
    event.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc('complete_google_signup', { account_type: role });
    if (error) { setErr(errText(error)); setBusy(false); return; }
    await refresh();
    navigate('/portal/' + role + '/onboarding', { replace: true });
  };
  return <main className="p-loading" style={{ padding: 16 }}>
    <form className="card pf" onSubmit={finish} style={{ width: '100%', maxWidth: 440, minWidth: 0 }}>
      <h1 style={{ fontSize: 28 }}>Finish joining Karing4Life</h1>
      <label htmlFor="google-role">Choose your account type</label>
      <select className="psel" id="google-role" required value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="">Select an account type</option>
        {roles.map((r) => <option key={r} value={r}>{ROLE_META[r].label}</option>)}
      </select>
      <label className="check"><input type="checkbox" required /><span>I agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</span></label>
      {err && <p role="alert">{err}</p>}
      <button className="btn btn-primary" disabled={busy}>Continue</button>
      <button type="button" className="link-btn" onClick={signOut}>Sign out</button>
    </form>
  </main>;
}

export default function PortalApp() {
  const { ready, user, profile, signOut, loadErr, refresh } = useAuth();
  const loc = useLocation();
  if (ready && user && !profile && loadErr) {
    // signed in, but the account couldn't be loaded: never leave them on a spinner
    return (
      <div className="p-loading" style={{ padding: 24 }}>
        <div className="card" style={{ maxWidth: 440, textAlign: 'center' }}>
          <h2>We couldn’t open your account</h2>
          <p className="muted" style={{ margin: '8px 0 16px' }}>{errText(loadErr)} Try again, or sign out and sign back in.</p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <Btn variant="primary" onClick={refresh}>Try again</Btn>
            <Btn variant="ghost" onClick={signOut}>Sign out</Btn>
          </div>
        </div>
      </div>
    );
  }
  if (!ready || (user && !profile)) return <Boot />;
  if (!user) {
    const failed = new URLSearchParams(loc.search).has('error') || new URLSearchParams(loc.hash.slice(1)).has('error');
    if (failed) return <Navigate to={'/signin?google=failed' + (loc.pathname !== '/portal' ? '&next=' + encodeURIComponent(loc.pathname) : '')} replace />;
    return <Navigate to={justSignedOut() ? '/' : '/signin?next=' + encodeURIComponent(loc.pathname)} replace />;
  }
  if (profile.needsGoogleSetup) return <GoogleSetup />;
  if (profile.status === 'suspended' || !profile.roles?.length) {
    return (
      <div className="p-loading" style={{ padding: 24 }}>
        <div className="card" style={{ maxWidth: 440, textAlign: 'center' }}>
          <h2>Account unavailable</h2>
          <p className="muted" style={{ margin: '8px 0 16px' }}>This account is suspended. If you think this is a mistake, email support@karing4life.com.</p>
          <Btn variant="ghost" onClick={signOut}>Sign out</Btn>
        </div>
      </div>
    );
  }
  return (
    <Suspense fallback={<Boot />}>
      <Routes>
        <Route index element={<Home />} />
        <Route path=":role/*" element={<RolePortal />} />
      </Routes>
    </Suspense>
  );
}
