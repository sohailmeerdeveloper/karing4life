"""Offline password recovery. All sessions and links here are synthetic."""
from playwright.sync_api import sync_playwright, expect
import review_test as site


def run(browser):
    ctx = site.setup(browser)
    page = ctx.new_page()
    site.login(page, True, '/portal/family/settings')
    reset = site.origin + '/reset-password'
    page.goto(reset + '#error=access_denied&error_code=otp_expired')
    page.get_by_text('This reset link has expired', exact=False).wait_for(timeout=5000)
    assert not page.locator('#rPw').count()
    page.goto(reset)
    page.get_by_text('This reset link has expired', exact=False).wait_for(timeout=5000)
    assert not page.locator('#rPw').count()
    print('PASS normal session cannot open a missing or expired recovery link')
    page.goto(site.origin + '/portal/family/settings')
    page.goto(reset + '#access_token=fake-recovery&refresh_token=test-only&expires_in=3600&token_type=bearer&type=recovery')
    page.locator('#rPw').wait_for()
    page.locator('#rPw').fill('ExampleOnly123')
    page.locator('#rPw2').fill('ExampleOnly124')
    page.get_by_role('button',name='Save new password').click()
    page.get_by_text('The two passwords don’t match.',exact=True).wait_for()
    print('PASS fresh recovery and mismatched password validation')
    page.reload()
    page.get_by_text('This reset link has expired', exact=False).wait_for(timeout=5000)
    assert not page.locator('#rPw').count()
    assert not site.errors
    ctx.close()
    print('PASS stripped callback cannot be reused after reload')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        run(browser)
        browser.close()
