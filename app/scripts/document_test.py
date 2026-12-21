"""Offline file picker, validation, write failures and both signed preview flows."""
from urllib.parse import urlparse
from email.parser import BytesParser
from email.policy import default
from pathlib import Path
import review_test as site
from playwright.sync_api import sync_playwright, expect

docs, objects, decisions = [], {}, []
failure = None
cors = {'access-control-allow-origin': '*'}


def serve(route):
    req = route.request
    path = urlparse(req.url).path
    if path.endswith('/admin_verify'):
        if sorted(req.post_data_json['p_expected_ids']) != sorted(d['id'] for d in docs):
            return route.fulfill(status=409, json={'code': 'PT409', 'message': 'Documents changed.'}, headers=cors)
        decisions.append(req.post_data_json)
    if path.endswith('/verification_documents'):
        if req.method == 'POST':
            if failure == 'database':
                return route.fulfill(status=400, json={'message': 'failed'}, headers=cors)
            docs.append(dict(req.post_data_json, status='pending', id=str(len(docs)), created_at=site.now))
        return route.fulfill(json=docs, headers=cors)
    if path.startswith('/storage/v1/object/'):
        key = path.split('/verification/')[-1]
        if '/sign/' in path:
            if req.method == 'POST':
                assert req.post_data_json['expiresIn'] == 120
                return route.fulfill(json={'signedURL': '/object/sign/verification/' + key + '?token=offline'}, headers=cors)
            mime = 'application/pdf' if key.endswith('.pdf') else 'image/webp'
            return route.fulfill(body=objects[key], content_type=mime)
        if req.method == 'DELETE':
            for key in req.post_data_json['prefixes']:
                objects.pop(key)
            return route.fulfill(json=[], headers=cors)
        if failure == 'storage':
            return route.fulfill(status=400, json={'message': 'failed'}, headers=cors)
        header = ('Content-Type: ' + req.headers['content-type'] + '\r\n\r\n').encode()
        message = BytesParser(policy=default).parsebytes(header + req.post_data_buffer)
        objects[key] = list(message.iter_parts())[-1].get_payload(decode=True)
        return route.fulfill(json={'Key': key}, headers=cors)
    site.serve(route)


def choose(page, name, mime, data):
    with page.expect_file_chooser() as picker:
        page.locator('.drop').first.press('Enter')
    picker.value.set_files(dict(name=name, mimeType=mime, buffer=data))


def preview(page, label, index=0):
    with page.context.expect_page() as opened:
        page.get_by_role('button', name=label, exact=True).nth(index).click()
    popup = opened.value
    popup.wait_for_url('**/sign/verification/**')
    if '.pdf' not in popup.url:
        popup.wait_for_function('document.images[0]?.naturalWidth > 0')
    popup.close()


def sample_pdf():
    stream = 'BT /F1 24 Tf 30 100 Td (QA ONLY) Tj ET'
    parts = ['<< /Type /Catalog /Pages 2 0 R >>',
             '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
             '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
             '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
             f'<< /Length {len(stream)} >>\nstream\n{stream}\nendstream']
    pdf = '%PDF-1.4\n'
    table = 'xref\n0 6\n0000000000 65535 f \n'
    for i, part in enumerate(parts, 1):
        table += f'{len(pdf):010d} 00000 n \n'
        pdf += f'{i} 0 obj\n{part}\nendobj\n'
    return (pdf + table + f'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{len(pdf)}\n%%EOF\n').encode()


def run(browser, width):
    global failure
    site.role = 'caregiver'
    ctx = site.setup(browser, width)
    ctx.route('**/*', serve)
    page = ctx.new_page()
    site.login(page, True, '/portal/caregiver/verification')
    pdf = sample_pdf()
    for name, mime, data, error in [
        ('empty.pdf', 'application/pdf', b'', 'empty'),
        ('bad.pdf', 'application/pdf', b'bad', 'incomplete'),
        ('bad.png', 'image/png', b'bad', 'open that image'),
        ('bad.txt', 'text/plain', b'bad', 'Please upload a PNG'),
    ]:
        choose(page, name, mime, data)
        page.get_by_text(error, exact=False).last.wait_for()
        assert not objects and not docs
    for failure, message in [('storage', 'Upload failed'), ('database', 'Document save not confirmed')]:
        choose(page, 'QA.pdf', 'application/pdf', pdf)
        page.get_by_text(message, exact=True).wait_for()
        assert not objects and not docs
    failure = None
    choose(page, 'QA.pdf', 'application/pdf', pdf)
    expect(page.locator('.doc-row')).to_have_count(1)
    assert objects[docs[0]['file_path']] == pdf
    logo = Path(__file__).resolve().parents[2] / 'assets/karing4life-logo-olive-360.png'
    choose(page, 'logo.png', 'image/png', logo.read_bytes())
    expect(page.locator('.doc-row')).to_have_count(2)
    page.reload()
    preview(page, 'View')
    preview(page, 'View', 1)
    ctx.close()
    site.role = 'admin'
    ctx = site.setup(browser, width)
    ctx.route('**/*', serve)
    page = ctx.new_page()
    site.login(page, True, '/portal/admin/verification')
    expect(page.locator('.doc-row')).to_have_count(2)
    site.fits(page)
    preview(page, 'Open document')
    preview(page, 'Open document', 1)
    docs.pop()  # The uploader removed a file while the queue was open.
    page.get_by_role('button', name='Approve', exact=True).click()
    expect(page.locator('.doc-row')).to_have_count(1)
    assert not decisions, 'Submitted a decision for a stale set of documents'
    page.get_by_text('Documents changed', exact=True).wait_for()
    page.get_by_role('button', name='Approve', exact=True).click()
    page.get_by_text('Local Test is verified', exact=True).wait_for()
    assert len(decisions) == 1 and decisions.pop()['p_decision'] == 'verified'
    ctx.close()
    assert not site.errors
    objects.clear()
    docs.clear()
    print('PASS validation, failed writes, cleanup, member and admin preview', width)


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chromium')
        for width in (1280, 390):
            run(browser, width)
        browser.close()
