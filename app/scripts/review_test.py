"""Offline regression checks. Build first. Run with py scripts/review_test.py.
All site assets are served from dist and every API request is intercepted.
"""
from pathlib import Path
from urllib.parse import parse_qs, urlparse
import time
import os
from playwright.sync_api import sync_playwright

dist = Path(__file__).resolve().parents[1] / 'dist'
origin = 'http://127.0.0.1:4178'
uid = '00000000-0000-4000-8000-000000000001'
post = '00000000-0000-4000-8000-000000000002'
now = '2026-12-15T09:00:00Z'
user = dict(id=uid, email='test@example.invalid', app_metadata={'provider': 'email'}, user_metadata={})
token = dict(user=user, access_token='fake-local-token', refresh_token='test-only', token_type='bearer',
             expires_in=3600, expires_at=int(time.time()) + 3600)
signup, errors = [], []
google = False
google_signup = None
completed_roles = []
legacy = False
role = 'family'
pending = False
reviewed = False
fail_table = None
deletion_requested = False


def serve(route):
    global pending, role, reviewed, deletion_requested
    req = route.request
    url = urlparse(req.url)
    path = url.path
    if req.url.startswith(origin + '/'):
        asset = (dist / path.lstrip('/')).resolve()
        if dist in asset.parents and asset.is_file():
            return route.fulfill(path=asset)
        return route.fulfill(path=dist / 'index.html')
    if url.hostname == 'challenges.cloudflare.com':
        return route.fulfill(content_type='application/javascript', body="""
          window.turnstile={render(el,o){queueMicrotask(()=>o.callback('mock'));return 1},remove(){}}
        """)
    if not url.hostname.endswith('.supabase.co'):
        return route.abort()
    data = []
    table = path.split('/')[-1]
    if table == fail_table:
        return route.fulfill(status=400, json={'message':'Offline test failure'}, headers={'access-control-allow-origin':'*'})
    if table == 'admin_stats':
        data = dict(signups_by_day=[], revenue_by_month=[], subs_by_region=[], users=0, revenue_30d_cents=0)
    if table == 'agency_profiles':
        if req.method=='PATCH':
            assert req.post_data_json['about']==''
            assert req.post_data_json['ein'] is None
        data = [dict(user_id=uid, business_name='QA Test Agency')]
    if table == 'social_worker_profiles':
        data = [dict(user_id=uid, credential='LCSW',verification='unverified')]
    if table == 'verify':
        data = token
    if table == 'set_deletion_request':
        deletion_requested = not req.post_data_json['withdraw']
    if table == 'deletion_requests' and deletion_requested:
        data = [dict(user_id=uid, requested_at=now, processing=False)]
    if table == 'settings':
        data = {'external': {'google': google}}
    if table == 'authorize':
        query = parse_qs(url.query)
        assert query['provider'] == ['google']
        callback = origin + '/portal'
        if google_signup:
            callback += '?signup=' + google_signup
        assert query['redirect_to'] == [callback]
        return route.fulfill(content_type='text/html', body=(
            f"<script>location.replace('{callback}#access_token=fake-local-token&refresh_token=test-only"
            "&token_type=bearer&expires_in=3600')</script>"
        ))
    if table == 'signup':
        signup.append(req.post_data_json['data'])
        data = user
    if table == 'user':
        data = user
    if table == 'token':
        data = token
    if table == 'profiles' and not pending:
        data = [dict(id=uid, full_name='Local Test', roles=[role], region_key='suffolk', status='active',
                     settings={'guides': {role: True}}, onboarded=True, welcome_sent_at=now)]
    if table == 'complete_google_signup':
        role = req.post_data_json['account_type']
        body = req.post_data_json
        assert body['accepted_terms'] is True
        details = body['details']
        assert details['full_name'] == 'Local Test'
        expected = {'family': dict(region_key='suffolk', recipient='Pediatric', duration='Fill-in'),
                    'agency': dict(business_name='Local Agency'),
                    'caregiver': dict(credential='PCA (Personal Care Assistant)'),
                    'socialworker': dict(credential='LCSW')}
        assert expected[role].items() <= details.items()
        completed_roles.append(role)
        pending = False
    if table == 'caregiver_profiles':
        data = [dict(user_id=uid, credential='Companion / non-skilled', care_types=['rn'], service_regions=['suffolk'])]
    if table == 'family_profiles':
        data = [dict(user_id=uid, care_types=['rn', 'companion'], recipient='Pediatric', duration=None if legacy else 'Fill-in')]
    if table == 'notifications':
        data = [dict(id=uid, kind='korner', title='New comment on your Kommunity Korner post', body='Open the discussion to read and reply.', link='/kommunity?post=' + post, created_at=now)]
    if table == 'kk_posts':
        data = [dict(id=post, title='Open item', author_id=uid, status='open', created_at=now),
                dict(id=uid, title='Hidden item', author_id=uid, status='hidden', body='Private review', created_at=now)]
    if table == 'kk_feed':
        data = [dict(id=post, title='Test item', body='Supplies to share', category='Supplies',
                     comments=1, author_name='Member', created_at=now)]
    if table == 'kk_thread':
        data = [dict(id=uid, body='Test comment', author_name='Member', created_at=now)]
    if table == 'kk_family_activity':
        if req.method == 'PATCH':
            reviewed = True
        if not reviewed:
            data = [dict(user_id=uid, flagged_at=now)]
    if table == 'member_cards':
        data = [dict(id=uid, full_name='Test Family')]
    if 'vnd.pgrst.object' in req.headers.get('accept','') and isinstance(data, list):
        data = data[0] if data else {}
    return route.fulfill(json=data, headers={'access-control-allow-origin': '*', 'content-range': '0-0/1'})


def setup(browser, width=1280):
    ctx = browser.new_context(viewport={'width': width, 'height': 900}, service_workers='block')
    ctx.route('**/*', serve)
    ctx.route_web_socket('**/*', lambda ws: None)
    ctx.add_init_script("if (location.origin === 'http://127.0.0.1:4178') localStorage.setItem('k4l-joined','1')")
    ctx.on('weberror', lambda e: errors.append(str(e.error)))
    ctx.set_default_timeout(12000)
    return ctx


def login(page, keep, dest):
    page.goto(origin + '/signin?next=' + dest)
    page.fill('#sEmail', user['email'])
    page.fill('#sPw', 'Password123')
    page.locator('#sKeep').set_checked(keep)
    page.click('#signinForm [type=submit]')
    page.wait_for_url(origin + dest)
    assert page.evaluate("!!localStorage.getItem('k4l-auth')") == keep
    assert page.evaluate("!!sessionStorage.getItem('k4l-auth')") != keep


def capture(page, selector, name):
    if os.getenv('K4L_REVIEW'):
        page.locator(selector).first.screenshot(path=Path(os.environ['K4L_REVIEW']) / (name + '.png'), animations='disabled')


def fits(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), page.url


def run(pw):
    global legacy, role, google, pending, google_signup, fail_table, reviewed, deletion_requested
    browser = pw.chromium.launch()
    if not os.getenv('K4L_PORTALS_ONLY'):
        ctx = setup(browser, 360)
        page = ctx.new_page()
        page.goto(origin + '/join?care=rn&region=suffolk')
        page.wait_for_selector('#fReg')
        assert not page.locator('#fAddr,#fZip,#fCity').count()
        assert not page.locator('.google-btn').count()
        assert page.is_checked('[name=fCare][value=rn]')
        page.locator('[name=fCare][value=companion]').check()
        fits(page)
        capture(page, '.signup-care','care')
        for selector, value in [('jName','QA Test'), ('jEmail',user['email']), ('jPw','Password123')]:
            page.fill('#' + selector, value)
        page.check('#jTerms')
        page.click('#joinSubmit')
        page.wait_for_selector('.toast-confirmation')
        capture(page, '.toast-confirmation', 'confirmation')
        page.wait_for_timeout(11000)
        assert page.locator('.toast-confirmation').is_visible()
        page.get_by_role('button', name='Exit email confirmation').click()
        assert not page.locator('.toast-confirmation').count()
        assert signup[-1]['care_types'] == ['rn','companion']
        assert 'address' not in signup[-1] and 'zip' not in signup[-1]
        page.goto(origin + '/join?role=caregiver')
        page.wait_for_selector('#gCred', state='attached')
        assert page.locator('#gCred optgroup').count() == 2
        assert page.locator('#gCred optgroup option').count() == 17
        for width in [320, 360, 375, 390, 414, 480, 768]:
            page.set_viewport_size({'width': width, 'height': 800})
            page.locator('#credential-trigger').click()
            headings = page.locator('.credential-picker h3')
            assert headings.all_text_contents() == ['Non-Skilled Care', 'Skilled Care']
            assert headings.evaluate_all('els => els.every(e => Number(getComputedStyle(e).fontWeight) >= 700)')
            page.get_by_role('button', name='Companion caregiver', exact=True).click()
            assert page.locator('#gCred').input_value() == 'Companion caregiver'
            fits(page)
        page.set_viewport_size({'width': 1280, 'height': 800})
        page.select_option('#gCred','PCA (Personal Care Assistant)')
        page.locator('[name=greg][value=nassau]').check()
        page.fill('#jName','QA Test')
        page.fill('#jEmail',user['email'])
        page.fill('#jPw','Password123')
        page.check('#jTerms')
        page.click('#joinSubmit')
        page.wait_for_selector('.toast-confirmation')
        assert signup[-1]['credential']=='PCA (Personal Care Assistant)' and signup[-1]['service_regions']==['nassau']
        for path in ['/families','/membership','/caregivers','/contact']:
            page.goto(origin + path)
            page.wait_for_selector('h1')
            assert 'trial code' not in page.inner_text('body').lower()
            fits(page)
            if path == '/membership':
                capture(page, '.sum-trial', 'trial')
            if path == '/families':
                assert 'Start free conversations' in page.inner_text('body')
                assert 'Choose any mix' in page.inner_text('body')
        ctx.close()
        print('PASS mobile signup, confirmation, credentials, care choices and copy')
        ctx = setup(browser)
        page = ctx.new_page()
        other = ctx.new_page()
        other.goto(origin+'/signin')
        other.wait_for_selector('#signinForm')
        dest = '/portal/family/requests/new'
        login(page, False, dest)
        page.wait_for_selector('.day-b')
        page.reload()
        page.wait_for_selector('.day-b')
        assert other.url.startswith(origin+'/signin')
        selected = page.locator('.chips [aria-pressed=true]').all_text_contents()
        assert {'RN','Companion Care','Pediatric','Fill-in'} <= set(selected), selected
        capture(page, '.card:has([aria-label="Skilled care"])', 'request')
        page.goto(origin+'/portal/family/notifications')
        capture(page, '.notif-row', 'comment')
        page.click('.notif-row')
        page.get_by_text('Test comment',exact=True).wait_for()
        assert page.url == origin+'/kommunity?post='+post
        page.close()
        other.reload()
        other.wait_for_selector('#signinForm')
        print('PASS temporary session, two tabs, reload, request defaults and Korner link')
        role='caregiver'
        login(other, True, '/portal/caregiver/profile')
        other.wait_for_selector('.psel')
        assert other.get_by_label('Primary credential').input_value() == 'Companion / non-skilled'
        other.reload()
        other.get_by_text('Schedule',exact=True).first.click()
        other.wait_for_selector('.day-b')
        for width in [320,360,375,390,414,480,768,1024,1440]:
            other.set_viewport_size({'width':width,'height':820})
            fits(other)
            tabs = other.get_by_role('tablist', name='Profile sections')
            assert tabs.evaluate('el => el.scrollWidth <= el.clientWidth'), width
            if width == 375:
                other.get_by_role('button', name='Monday', exact=True).click()
                other.get_by_role('button', name='Wednesday', exact=True).click()
                capture(other, '.sched-slot.open', 'schedule')
            dims = other.locator('.day-b').evaluate_all("""els => els.map(el=>{
              let r=document.createRange();r.selectNodeContents(el); let text=r.getBoundingClientRect(), b=el.getBoundingClientRect();
              return [el.innerText, text.x-b.x,b.right-text.right]})""")
            assert len(dims)==7 and all(min(l,r)>=0 and abs(l-r)<1 for _,l,r in dims), (width,dims)
        ctx.close()
        print('PASS remembered session, legacy credential and weekday fit at nine widths')
        google=True
        pending=True
        user['app_metadata']['provider']='google'
        ctx=setup(browser)
        page=ctx.new_page()
        page.goto(origin+'/portal?error=access_denied')
        page.get_by_text('Sign-in was canceled', exact=False).wait_for()
        ctx.close()
        for google_signup in ('family', 'caregiver', 'agency', 'socialworker'):
            pending = True
            ctx = setup(browser, 360)
            page = ctx.new_page()
            page.goto(origin+'/join?role='+google_signup)
            page.click('.google-btn')
            page.wait_for_selector('#joinSubmit')
            assert page.input_value('input[name=role]:checked') == google_signup
            assert page.locator('#jEmail').is_editable() is False
            assert page.locator('#jPw, .google-btn').count() == 0
            fits(page)
            if google_signup == 'family':
                capture(page, '#joinForm', 'google')
                page.goto(origin+'/portal/family')
                page.wait_for_selector('input[name=role]')
                assert page.locator('#joinSubmit').count() == 0
                page.check('input[value=family]')
            page.fill('#jName', '  ')
            page.click('#joinSubmit')
            page.wait_for_selector('#jName-err')
            assert page.locator('#jTerms-err').count() == 1
            assert pending
            page.fill('#jName', 'Local Test')
            page.check('#jTerms')
            if google_signup == 'family':
                page.wait_for_selector('#fReg-err')
                page.select_option('#fReg','suffolk')
                page.select_option('#fRecip','Pediatric')
                page.select_option('#fDur','Fill-in')
            elif google_signup == 'agency':
                page.wait_for_selector('#aBiz-err')
                page.fill('#aBiz','Local Agency')
            elif google_signup == 'caregiver':
                page.wait_for_selector('#gCred-err')
                page.click('#credential-trigger')
                page.get_by_role('button', name='PCA (Personal Care Assistant)', exact=True).click()
            else:
                page.select_option('#sCred','LCSW')
            page.click('#joinSubmit')
            page.wait_for_url(origin+'/portal/'+google_signup+'/onboarding')
            ctx.close()
        legacy = True
        role = 'family'
        google_signup = 'agency'
        ctx = setup(browser)
        page = ctx.new_page()
        page.goto(origin+'/join?role=agency')
        page.click('.google-btn')
        page.wait_for_selector('#fReg')
        assert page.input_value('#fReg') == 'suffolk'
        assert page.input_value('#fRecip') == 'Pediatric'
        assert page.locator('input[name=role], #aBiz').count() == 0
        ctx.close()
        legacy = False
        # An existing family must keep its role, even from a caregiver signup link.
        role = 'family'
        for google_signup, keep in ((None, False), (None, True), ('caregiver', True)):
            ctx = setup(browser)
            page = ctx.new_page()
            page.goto(origin+('/join?role=caregiver' if google_signup else '/signin'))
            if not google_signup:
                page.locator('#sKeep').set_checked(keep)
            page.click('.google-btn')
            page.wait_for_url(origin+'/portal/family**')
            assert page.evaluate("!!localStorage.getItem('k4l-auth')") == keep
            assert page.evaluate("!!sessionStorage.getItem('k4l-auth')") != keep
            ctx.close()
        assert completed_roles == ['family', 'caregiver', 'agency', 'socialworker']
        print('PASS Google signup for four roles, terms, returning accounts and session preferences')
        role='admin'
        ctx=setup(browser)
        page=ctx.new_page()
        login(page, True, '/portal/admin/kommunity')
        page.get_by_text('Mark reviewed',exact=True).wait_for()
        link = page.get_by_role('link', name='Open item')
        assert link.get_attribute('href') == '/kommunity?post=' + post
        assert link.get_attribute('target') in (None, '_self')
        page.get_by_text('Hidden item', exact=True).click()
        assert page.get_by_text('Private review', exact=True).is_visible()
        capture(page, '.card:has-text("Mark reviewed")', 'moderation')
        page.get_by_text('Mark reviewed',exact=True).click()
        page.get_by_text('Mark reviewed',exact=True).wait_for(state='hidden')
        assert reviewed
        ctx.close()
        assert not errors, errors
        print('PASS simulated Google setup and admin review')
    google = False
    routes = {
        'family': 'requests requests/new find saved verification billing',
        'socialworker': 'requests requests/new find saved verification billing',
        'caregiver': 'profile regions posts verification billing',
        'agency': 'jobs jobs/new find saved company regions verification billing',
        'admin': 'users verification reports posts inbox revenue catalog kommunity logs platform'
    }
    total = 0
    for role, pages in routes.items():
        if os.getenv('K4L_TEST_ROLE') and role != os.getenv('K4L_TEST_ROLE'): continue
        ctx = setup(browser, 390 if role != 'admin' else 1280)
        page = ctx.new_page()
        base = '/portal/' + role
        login(page, True, base + '/settings')
        if role == 'admin':
            page.get_by_text('Administrator account', exact=True).wait_for()
            assert not page.get_by_text('Delete…', exact=True).count()
        else:
            page.get_by_text('Delete…', exact=True).click()
            page.get_by_text('Send verification code', exact=True).click()
            page.locator('#vc-code').fill('123456')
            page.get_by_role('button', name='Confirm', exact=True).click()
            page.get_by_text('Withdraw request', exact=True).click()
            page.get_by_text('Delete…', exact=True).wait_for()
            assert not deletion_requested
        details = {
            'family': ['requests/'+post, 'requests/'+post+'/edit', 'caregivers/'+uid],
            'socialworker': ['requests/'+post, 'requests/'+post+'/edit', 'caregivers/'+uid],
            'agency': ['jobs/'+post, 'jobs/'+post+'/edit', 'caregivers/'+uid],
            'admin': ['users/'+uid],
            'caregiver': ['posts/'+post],
        }
        for path in [''] + pages.split() + details[role] + ['notifications','settings','help','messages'] + (['onboarding'] if role!='admin' else []):
            dest = origin + base + ('/' + path if path else '')
            page.goto(dest)
            page.wait_for_selector('main', timeout=6000)
            page.wait_for_function("document.querySelector('main')?.innerText.trim().length > 5", timeout=6000)
            page.wait_for_timeout(200)
            assert page.url == dest, (dest,page.url)
            assert not errors, (dest,errors)
            assert not page.get_by_text('We couldn’t load this page.',exact=False).count(), dest
            assert len(page.locator('main').inner_text().strip())>5, dest
            fits(page)
            if role == 'agency' and path == 'company':
                page.locator('main textarea').fill('  ')
                page.get_by_role('button', name='Save changes').last.click()
                page.get_by_text('Company profile saved', exact=True).wait_for()
            if role == 'agency' and path == 'onboarding':
                page.get_by_role('button', name='Continue', exact=True).click()
                page.get_by_text('Choose the regions you recruit in', exact=True).wait_for()
            total += 1
        if role != 'admin':
            fail_table = ('social_worker' if role=='socialworker' else role) + '_profiles'
            page.goto(origin + base + '/settings')
            page.get_by_text('We couldn’t open your account', exact=True).wait_for()
            assert not page.locator('main form').count()
            fail_table = None
            page.get_by_role('button', name='Try again',exact=True).click()
            page.get_by_text('Delete…', exact=True).wait_for()
        fail_table = 'admin_stats' if role=='admin' else 'payments'
        page.goto(origin + base + ('/revenue' if role=='admin' else '/billing'))
        retry = page.get_by_role('button', name='Try again',exact=True)
        retry.wait_for()
        fail_table = None
        retry.click()
        retry.wait_for(state='hidden')
        page.locator('main h1').wait_for()
        if role != 'admin':
            page.goto(origin+'/portal/admin/users')
            page.wait_for_url(origin+base)
        ctx.close()
        assert not errors, (role,errors)
        print('PASS portal routes, account actions and recovery', role)
    print('PASS', total, 'portal routes')
    browser.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        run(pw)
