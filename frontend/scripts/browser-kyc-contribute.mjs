import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const port = 5187;
const baseUrl = `http://127.0.0.1:${port}`;

const vite = spawn(
  process.execPath,
  ['./node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
  { cwd: new URL('..', import.meta.url), stdio: 'pipe' },
);

async function waitForServer(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`Vite server did not start on ${url}`);
}

try {
  await waitForServer(`${baseUrl}/tai-khoan`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    let currentSessionMode = 'USER'; // 'USER' | 'BIZ_PENDING' | 'BIZ_APPROVED' | 'ADMIN'
    let registeredBizBody = null;
    let contributedPayloads = [];
    let kycDecisionBody = null;
    let placeModerationBody = null;
    let quickApproveBody = null;
    let reportModerationBody = null;
    let reviewModerationBody = null;
    let reviewMediaDecisionBody = null;

    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      const method = route.request().method();

      if (path.endsWith('/api/v1/auth/kyc-documents') && method === 'POST') {
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            document_id: '11111111-1111-4111-8111-111111111111',
            document_url: '/api/identity/api/v1/kyc-documents/11111111-1111-4111-8111-111111111111',
            mime_type: 'application/pdf',
          }),
        });
      }
      if (path.endsWith('/api/v1/auth/register') && method === 'POST') {
        registeredBizBody = route.request().postDataJSON();
        return route.fulfill({
          status: 202,
          contentType: 'application/json',
          headers: { 'X-Email-Verification-Required': 'false' },
          body: JSON.stringify({ request_id: crypto.randomUUID(), status: 'ACCEPTED', version: 1 }),
        });
      }
      if (path.endsWith('/api/v1/auth/login') && method === 'POST') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            access_token: 'stub.eyJhY2NvdW50VHlwZSI6IkJVU0lORVNTIn0.sig',
            refresh_token: 'stub-refresh',
            token_type: 'Bearer',
            expires_in: 600,
          }),
        });
      }
      if (path.endsWith('/api/v1/me') && method === 'GET') {
        const roles =
          currentSessionMode === 'ADMIN'
            ? ['ADMIN']
            : currentSessionMode.startsWith('BIZ')
              ? ['BUSINESS']
              : ['USER'];
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            user_id: '22222222-2222-4222-8222-222222222222',
            display_name: currentSessionMode.startsWith('BIZ') ? 'Công ty TNHH Biển Xanh' : 'Nguyễn Văn Du Khách',
            status: 'ACTIVE',
            roles,
            version: 1,
          }),
        });
      }
      if (path.endsWith('/api/v1/me/kyc-status') && method === 'GET') {
        const account_type = currentSessionMode.startsWith('BIZ') ? 'BUSINESS' : 'USER';
        const kyc_status =
          currentSessionMode === 'BIZ_PENDING'
            ? 'PENDING'
            : currentSessionMode === 'BIZ_APPROVED'
              ? 'APPROVED'
              : 'NONE';
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ user_id: '22222222-2222-4222-8222-222222222222', account_type, kyc_status }),
        });
      }
      if (path.includes('/api/v1/categories')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              { id: '30000000-0000-4000-8000-000000000001', name: 'Khách sạn & Lưu trú', active: true, version: 1 },
              { id: '30000000-0000-4000-8000-000000000002', name: 'Điểm tham quan', active: true, version: 1 },
            ],
            next_cursor: null,
          }),
        });
      }
      if (path.includes('/api/v1/geographic-units')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [{ id: '40000000-0000-4000-8000-000000000001', name: 'Đà Nẵng', level: 'PROVINCE', version: 1 }],
            next_cursor: null,
          }),
        });
      }
      if (path.endsWith('/api/v1/places/contribute/upload') && method === 'POST') {
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            file_id: crypto.randomUUID(),
            url: '/api/catalog/api/v1/contribute-files/' + crypto.randomUUID(),
          }),
        });
      }
      if (path.endsWith('/api/v1/places/contribute') && method === 'POST') {
        const body = route.request().postDataJSON();
        contributedPayloads.push(body);
        const status = currentSessionMode === 'BIZ_APPROVED' ? 'PUBLISHED' : 'PENDING_APPROVAL';
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ place_id: crypto.randomUUID(), name: body.name, status, version: 1 }),
        });
      }
      if (path.includes('/api/v1/places/contribute/mine') || path.includes('/api/v1/me/contributions')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], next_cursor: null }) });
      }
      if (path.includes('/api/v1/admin/businesses') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                business_profile_id: '55555555-5555-4555-8555-555555555555',
                company_name: 'Công ty TNHH Biển Xanh',
                tax_code: '0312345678',
                email: 'partner@bienxanh.invalid',
                phone_number: '0901234567',
                headquarters_address: '12 Bạch Đằng, Đà Nẵng',
                business_license_url: '/api/identity/api/v1/kyc-documents/11111111-1111-4111-8111-111111111111',
                bank_name: 'Vietcombank',
                bank_branch: 'CN Đà Nẵng',
                bank_account_number: '0041000999888',
                bank_account_holder: 'CTY TNHH BIEN XANH',
                kyc_status: 'PENDING',
                version: 1,
              },
            ],
            next_cursor: null,
          }),
        });
      }
      if (path.includes('/api/v1/admin/businesses/') && path.endsWith('/kyc-status') && method === 'PATCH') {
        kycDecisionBody = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: '55555555-5555-4555-8555-555555555555', kyc_status: kycDecisionBody.kyc_status, version: 2 }),
        });
      }
      if (path.includes('/api/v1/admin/places/contributions') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                place_id: '66666666-6666-4666-8666-666666666666',
                name: 'Làng Chài Nam Ô',
                author_type: 'USER',
                business_category: 'Điểm tham quan',
                address: 'Nam Ô, Liên Chiểu, Đà Nẵng',
                description: 'Bãi đá rêu xanh tự nhiên tuyệt đẹp.',
                latitude: 16.1182,
                longitude: 108.1289,
                google_maps_url: 'https://www.google.com/maps/@16.1182,108.1289,16z',
                image_urls: [],
                status: 'PENDING_APPROVAL',
                version: 1,
              },
            ],
            next_cursor: null,
          }),
        });
      }
      if (path.includes('/api/v1/admin/places/') && path.endsWith('/approve') && method === 'PATCH') {
        quickApproveBody = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            place_id: '66666666-6666-4666-8666-666666666666',
            name: quickApproveBody.name,
            status: 'PUBLISHED',
            version: 2,
          }),
        });
      }
      if (path.includes('/api/v1/admin/places/') && path.endsWith('/status') && method === 'PATCH') {
        placeModerationBody = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ place_id: '66666666-6666-4666-8666-666666666666', status: placeModerationBody.status, version: 2 }),
        });
      }
      if (path.includes('/api/v1/admin/reviews/queue') && method === 'GET') {
        const st = url.searchParams.get('status') ?? 'PENDING';
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items:
              st === 'APPROVED'
                ? [
                    {
                      review_id: '77777777-7777-4777-8777-777777777777',
                      user_id: '22222222-2222-4222-8222-222222222222',
                      place_id: '66666666-6666-4666-8666-666666666666',
                      rating: 5,
                      content: 'Đánh giá đã duyệt nằm trong approved-history.',
                      status: 'APPROVED',
                      review_media: [],
                      version: 2,
                    },
                  ]
                : [
                    {
                      review_id: '77777777-7777-4777-8777-777777777771',
                      user_id: '22222222-2222-4222-8222-222222222222',
                      place_id: '66666666-6666-4666-8666-666666666666',
                      rating: 4,
                      content: 'Đánh giá kèm ảnh review_media chờ duyệt.',
                      status: 'PENDING',
                      review_media: [
                        {
                          media_id: '88888888-8888-4888-8888-888888888888',
                          review_id: '77777777-7777-4777-8777-777777777771',
                          object_key: 'quarantine/22222222-2222-4222-8222-222222222222/88888888-8888-4888-8888-888888888888',
                          status: 'PENDING',
                          admin_preview_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
                        },
                      ],
                      version: 1,
                    },
                  ],
            next_cursor: null,
            as_of: new Date().toISOString(),
            watermark: 1,
          }),
        });
      }
      if (path.includes('/api/v1/admin/review-media/') && path.endsWith('/moderate') && method === 'POST') {
        reviewMediaDecisionBody = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ media_id: '88888888-8888-4888-8888-888888888888', status: reviewMediaDecisionBody.action === 'APPROVE' ? 'APPROVED' : 'REJECTED' }),
        });
      }
      if (path.includes('/api/v1/admin/reviews/') && path.endsWith('/moderate') && method === 'POST') {
        reviewModerationBody = route.request().postDataJSON();
        return route.fulfill({
          status: 202,
          contentType: 'application/json',
          body: JSON.stringify({ request_id: '77777777-7777-4777-8777-777777777777', status: 'COMPLETED', version: 3 }),
        });
      }
      if (path.includes('/api/v1/admin/reports') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                request_id: '99999999-9999-4999-8999-999999999999',
                review_id: '77777777-7777-4777-8777-777777777777',
                reason: 'Spam quảng cáo trái phép',
                report_status: 'OPEN',
                review_content: 'Nội dung vi phạm bị báo cáo.',
                version: 1,
              },
            ],
            next_cursor: null,
            as_of: new Date().toISOString(),
            watermark: 1,
          }),
        });
      }
      if (path.includes('/api/v1/admin/reports/') && path.endsWith('/moderate') && method === 'POST') {
        reportModerationBody = route.request().postDataJSON();
        return route.fulfill({
          status: 202,
          contentType: 'application/json',
          body: JSON.stringify({ request_id: '99999999-9999-4999-8999-999999999999', status: 'COMPLETED', version: 2 }),
        });
      }
      if (path.includes('/api/v1/me/notifications') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                notification_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                user_id: '22222222-2222-4222-8222-222222222222',
                category: 'KYC',
                status_badge: 'REJECTED',
                title: 'Hồ sơ KYC doanh nghiệp bị từ chối: Công ty TNHH Biển Xanh',
                body: 'Hồ sơ pháp nhân chưa đạt yêu cầu.',
                reason: 'Ảnh chụp Giấy phép ĐKDN bị mờ góc phải',
                read: false,
                version: 1,
              },
            ],
            next_cursor: null,
            as_of: new Date().toISOString(),
            watermark: 1,
          }),
        });
      }
      if (path.includes('/api/v1/admin/users/search') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                user_id: '00000000-0000-4000-8000-000000000099',
                email: 'admin@gmail',
                display_name: 'System Administrator',
                status: 'ACTIVE',
                roles: ['USER', 'ADMIN'],
                version: 1,
              },
            ],
            next_cursor: null,
            as_of: new Date().toISOString(),
            watermark: 1,
          }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], next_cursor: null, version: 1, personalization_enabled: false, consent_version: 1 }) });
    });

    // 1. Test SignUp BUSINESS KYB/KYC Form, Sticky Left Hero Alignment & TaxCode validation
    await page.goto(`${baseUrl}/tai-khoan`);
    await page.locator('.auth-mode-pill-tabs').getByRole('button').nth(1).click();
    await page.evaluate(() => document.fonts.ready);
    const userHeroRect = await page.locator('.auth-hero-title').boundingBox();
    const userSideRect = await page.locator('.auth-hero-side').boundingBox();
    await page.getByRole('radio', { name: /Doanh nghiệp \(BUSINESS\)/i }).click();
    const bizHeroRect = await page.locator('.auth-hero-title').boundingBox();
    const bizSideRect = await page.locator('.auth-hero-side').boundingBox();
    assert.equal(Math.round(bizSideRect.height), Math.round(userSideRect.height), 'Left hero height must stay locked to viewport when switching to BUSINESS');
    assert.equal(Math.round(bizHeroRect.y), Math.round(userHeroRect.y), 'Left hero title must not drop when switching to BUSINESS');
    await page.locator('#biz-tax-code').fill('12345');
    await page.locator('.auth-field-hint.is-invalid').waitFor();
    await page.locator('#biz-tax-code').fill('0312345678');
    assert.equal(await page.locator('.auth-field-hint.is-invalid').count(), 0);

    await page.locator('[name=email]').fill('partner@bienxanh.invalid');
    await page.locator('[name=phone]').fill('0901234567');
    await page.locator('[name=password]').fill('StrongBusinessPass123!');
    await page.locator('[name=confirm_password]').fill('StrongBusinessPass123!');
    await page.locator('[name=company_name]').fill('Công ty TNHH Biển Xanh');
    await page.locator('[name=headquarters_address]').fill('12 Bạch Đằng, Đà Nẵng');
    await page.locator('#biz-license-file').setInputFiles({
      name: 'giay-phep.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7\n<<>>\n'),
    });
    await page.locator('[name=bank_name]').fill('Vietcombank');
    await page.locator('[name=bank_branch]').fill('CN Đà Nẵng');
    await page.locator('[name=bank_account_number]').fill('0041000999888');
    await page.locator('[name=bank_account_holder]').fill('CTY TNHH BIEN XANH');
    await page.locator('.auth-form-body button[type=submit]').click();

    await page.locator('.auth-flow-notice').waitFor();
    assert.equal(registeredBizBody.account_type, 'BUSINESS');
    assert.equal(registeredBizBody.tax_code, '0312345678');

    // 2. Login as BUSINESS with PENDING KYC -> Contribute form MUST be locked!
    currentSessionMode = 'BIZ_PENDING';
    await page.locator('[name=password]').fill('StrongBusinessPass123!');
    await page.locator('.auth-form-body button[type=submit]').click();
    await page.getByTestId('header-avatar-menu').waitFor();

    await page.goto(`${baseUrl}/dong-gop`);
    await page.getByText(/Hồ sơ doanh nghiệp của bạn đang chờ Admin phê duyệt/i).waitFor();
    assert.equal(await page.locator('#contribute-place-name').isDisabled(), true);
    assert.equal(await page.locator('.contribute-fieldset button[type="submit"]').isDisabled(), true);

    // 3. Switch KYC to APPROVED (simulating Admin approval without relogin!) -> click "Kiểm tra lại KYC" -> Form unlocks!
    currentSessionMode = 'BIZ_APPROVED';
    await page.getByRole('button', { name: /Kiểm tra lại KYC/i }).click();
    await page.getByText(/Tài khoản Doanh nghiệp đã xác thực – Bài đăng sẽ được xuất bản ngay lập tức/i).waitFor();
    assert.equal(await page.locator('#contribute-place-name').isDisabled(), false);

    // Fill BUSINESS Contribute form: Google Maps URL auto-parses lat/lng!
    await page.locator('#contribute-place-name').fill('Khách sạn Biển Xanh – CN Mỹ Khê');
    await page.locator('#contribute-address').fill('100 Võ Nguyên Giáp, Đà Nẵng');
    await page.locator('#contribute-branch-license').setInputFiles({
      name: 'giay-phep-chi-nhanh.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7\nbranch\n'),
    });
    await page.locator('#contribute-gmaps-url').fill('https://www.google.com/maps/place/My+Khe/@16.054407,108.244202,16z');
    assert.equal(await page.locator('#contribute-lat').inputValue(), '16.054407');
    assert.equal(await page.locator('#contribute-lon').inputValue(), '108.244202');

    await page.locator('#contribute-categories').click();
    await page.getByRole('listbox').getByRole('option').first().click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Wi-Fi miễn phí/i }).click();
    await page.locator('#contribute-description').fill('Khách sạn ven biển Mỹ Khê đạt chuẩn 4 sao.');

    const pngHeader = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await page.locator('#contribute-images').setInputFiles([
      { name: 'anh-1.png', mimeType: 'image/png', buffer: pngHeader },
      { name: 'anh-2.png', mimeType: 'image/png', buffer: pngHeader },
    ]);
    await page.getByRole('button', { name: /Xuất bản cơ sở ngay lập tức/i }).click();
    await page.getByText(/xuất bản công khai ngay lập tức/i).first().waitFor();
    assert.equal(contributedPayloads.length, 1);
    assert.equal(contributedPayloads[0].image_urls.length, 2);
    assert.ok(contributedPayloads[0].branch_license_url);

    // 4. Switch to ADMIN -> verify /kiem-duyet redirects to /quan-tri?tab=moderation, no duplicate approval hub, approval & moderation tabs, /thong-bao & users!
    currentSessionMode = 'ADMIN';
    await page.goto(`${baseUrl}/kiem-duyet`);
    await page.waitForFunction(() => window.location.pathname === '/quan-tri' && new URLSearchParams(window.location.search).get('tab') === 'moderation');
    await page.locator('.moderation-console-layout').waitFor();
    assert.equal(await page.locator('.admin-approval-hub').count(), 0, 'Moderation tab must not duplicate AdminApprovalDashboard');
    assert.equal(
      await page.getByRole('navigation', { name: /Điều hướng ứng dụng/i }).getByRole('button', { name: 'Kiểm duyệt', exact: true }).count(),
      0,
      'Navbar must not contain removed Kiểm duyệt item',
    );

    // Switch to Approval tab -> verify Contribute Quick-Edit & Approve, KYC Approval, and Catalog verification tab
    await page.locator('[data-admin-tab="approval"]').click();
    await page.getByRole('tab', { name: /Đóng góp địa điểm/i }).click();
    await page.getByText('Làng Chài Nam Ô').waitFor();
    await page.getByRole('button', { name: /Sửa nhanh & Duyệt/i }).click();
    const drawer = page.getByRole('dialog', { name: /Sửa nhanh & Duyệt địa điểm/i });
    await drawer.waitFor();
    await drawer.locator('#qe-place-name').fill('Làng Chài Nam Ô (Đã biên tập)');
    await drawer.locator('#qe-place-geo').click();
    await page.getByRole('listbox').getByRole('option', { name: /Đà Nẵng/i }).click();
    await drawer.getByRole('button', { name: /Lưu & Duyệt/i }).click();
    await drawer.waitFor({ state: 'hidden' });
    assert.equal(quickApproveBody.name, 'Làng Chài Nam Ô (Đã biên tập)');
    assert.equal(quickApproveBody.geographicUnitId, '40000000-0000-4000-8000-000000000001');

    // Switch to KYC Approval tab
    await page.getByRole('tab', { name: /KYC tài khoản DN/i }).click();
    await page.getByText('0312345678').waitFor();
    await page.locator('.admin-approval-hub').getByRole('button', { name: /^Duyệt hồ sơ$/i }).click();
    assert.equal(kycDecisionBody.kyc_status, 'APPROVED');

    // Verify merged 3rd tab "Xác minh & Yêu cầu quản lý" replaces legacy accordion & avoids "claim" copy
    const catalogReviewTab = page.locator('.admin-approval-hub').getByRole('tab', { name: /Xác minh & Yêu cầu quản lý/i });
    await catalogReviewTab.click();
    await page.locator('#verify-kind').waitFor();
    await page.locator('#verify-id').waitFor();
    await page.locator('#verify-version').waitFor();
    await page.locator('#verify-reason').waitFor();
    const hubText = await page.locator('.admin-approval-hub').innerText();
    assert.ok(!/\bclaim\b/i.test(hubText), 'User-facing copy in UnifiedApprovalQueue must not use "claim"');

    // Verify top clearance below AppHeader (BackOfficeShell sits cleanly below sticky header without overlap)
    const headerOverlap = await page.evaluate(() => {
      const header = document.querySelector('header');
      const main = document.querySelector('main.main-content');
      if (!header || !main) return { ok: false, reason: 'missing header or main' };
      const hRect = header.getBoundingClientRect();
      const mRect = main.getBoundingClientRect();
      return { ok: mRect.top >= hRect.bottom - 1, headerBottom: hRect.bottom, mainTop: mRect.top };
    });
    assert.ok(headerOverlap.ok, `Expected main.main-content top >= header bottom, got ${JSON.stringify(headerOverlap)}`);

    // Switch back to Moderation tab -> verify ReasonRejectDialog (reject requires reason, approve does not), review_media, approved-history & reports!
    await page.locator('[data-admin-tab="moderation"]').click();
    assert.equal(await page.locator('#moderation-reason').count(), 0, 'Global #moderation-reason input must be removed');
    await page.getByText(/Ảnh đính kèm review_media/i).waitFor();
    const pendingReviewRow = page.locator('tr.moderation-row').first();

    // Reject opens ReasonRejectDialog; empty submit must mark textarea invalid & send 0 API calls
    await pendingReviewRow.locator('.mod-action-group').getByRole('button', { name: /^Từ chối$/i }).click();
    const rejectDialog = page.getByRole('dialog');
    await rejectDialog.waitFor();
    await rejectDialog.getByRole('button', { name: /Xác nhận từ chối/i }).click();
    await rejectDialog.locator('[role="alert"]').first().waitFor();
    assert.equal(await rejectDialog.locator('#reject-reason-textarea').getAttribute('aria-invalid'), 'true');
    assert.equal(reviewModerationBody, null, 'Reject without reason must not submit API request');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('[role="dialog"]').length === 0);
    await page.getByText(/Đánh giá kèm ảnh review_media chờ duyệt/).first().waitFor();

    // Approve without entering any reason must succeed and send a non-blank default reason
    await pendingReviewRow.locator('.mod-action-group').getByRole('button', { name: /^Duyệt$/i }).click();
    await page.getByText(/Đánh giá kèm ảnh review_media chờ duyệt/).first().waitFor({ state: 'detached' });
    assert.equal(reviewMediaDecisionBody.action, 'APPROVE');
    assert.equal(reviewModerationBody.action, 'APPROVE');
    assert.ok(String(reviewModerationBody.reason ?? '').trim().length > 0, 'Wire reason must remain non-blank for backend contract');

    await page.locator('#moderation-mode-select').click();
    await page.getByRole('listbox').locator('[role="option"][data-value="approved-history"]').click();
    await page.getByText(/Đánh giá đã duyệt nằm trong approved-history/).first().waitFor();
    await page.locator('tr.moderation-row').getByRole('button', { name: /^Ẩn đánh giá$/i }).click();
    await page.getByText(/Đánh giá đã duyệt nằm trong approved-history/).first().waitFor({ state: 'detached' });
    assert.equal(reviewModerationBody.action, 'HIDE');

    await page.locator('#moderation-mode-select').click();
    await page.getByRole('listbox').locator('[role="option"][data-value="reports"]').click();
    await page.getByText(/Nội dung vi phạm bị báo cáo/).first().waitFor();

    // Verify 1-column horizontal row, zero duplicate reason text, shortened #77777777 ID, single-row buttons, and VI/EN sync!
    const reportRow = page.locator('tr.moderation-row').first();
    const rowText = await reportRow.innerText();
    assert.equal(
      (rowText.match(/Spam quảng cáo trái phép/g) ?? []).length,
      1,
      'Report reason must appear exactly once without duplicate subtitle',
    );
    assert.ok(rowText.includes('#77777777'), 'Reported review ID must be shortened to #77777777');
    assert.ok(!rowText.includes('77777777-7777-4777-8777-777777777777'), 'Raw 36-char UUID must not be printed in row body');
    assert.ok(rowText.includes('CHỜ XỬ LÝ'), 'Status badge must be localized to CHỜ XỬ LÝ when VI is active');
    await page.getByTestId('header-avatar-menu').click();
    assert.ok((await page.getByTestId('menu-locale-toggle').innerText()).includes('VI'), 'Active language item must show VI when locale=vi');
    await page.keyboard.press('Escape');

    const resolveBox = await reportRow.getByRole('button', { name: 'Chấp nhận', exact: true }).boundingBox();
    const hideBox = await reportRow.getByRole('button', { name: 'Ẩn đánh giá', exact: true }).boundingBox();
    const dismissBox = await reportRow.getByRole('button', { name: 'Bỏ qua', exact: true }).boundingBox();
    assert.ok(Math.abs(resolveBox.y - hideBox.y) <= 2 && Math.abs(resolveBox.y - dismissBox.y) <= 2, 'All 3 report buttons must stay on a single horizontal row');

    // Toggle to EN -> verify EN labels + menu item shows EN, then toggle back to VI!
    await page.getByTestId('header-avatar-menu').click();
    await page.getByTestId('menu-locale-toggle').click();
    await reportRow.getByRole('button', { name: 'Hide Review', exact: true }).waitFor();
    await reportRow.getByRole('button', { name: 'Resolve', exact: true }).waitFor();
    await reportRow.getByRole('button', { name: 'Dismiss', exact: true }).waitFor();
    await page.getByTestId('header-avatar-menu').click();
    assert.ok((await page.getByTestId('menu-locale-toggle').innerText()).includes('EN'));
    await page.getByTestId('menu-locale-toggle').click();

    await reportRow.getByRole('button', { name: 'Ẩn đánh giá', exact: true }).click();
    await page.getByText(/Nội dung vi phạm bị báo cáo/).first().waitFor({ state: 'detached' });
    assert.equal(reportModerationBody.action, 'HIDE');

    // Verify All Modules renders exactly ONE approval hub and ONE moderation panel
    assert.equal(await page.locator('[data-admin-tab="all"]').count(), 0, 'Sidebar must not duplicate modules in an All tab');
    await page.goto(`${baseUrl}/quan-tri?tab=all`);
    await page.locator('.admin-approval-hub').waitFor();
    await page.locator('.moderation-console-layout').waitFor();
    assert.equal(await page.locator('.admin-approval-hub').count(), 1, 'All Modules must render AdminApprovalDashboard exactly once');
    assert.equal(await page.locator('.moderation-console-layout').count(), 1, 'All Modules must render CommunityModerationPanel exactly once');

    // Verify /thong-bao displays notification with Moderator Reason!
    await page.goto(`${baseUrl}/thong-bao`);
    await page.getByText('Ảnh chụp Giấy phép ĐKDN bị mờ góc phải').waitFor();

    // Verify /quan-tri Sidebar tabs & AdminUsersPanel email search!
    await page.goto(`${baseUrl}/quan-tri`);
    await page.locator('[data-admin-tab="users"]').click();
    await page.getByText('admin@gmail').waitFor();

    // Verify 320px & 390px responsive widths (matching P02 browser-nonai.mjs) have zero horizontal overflow!
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of ['/quan-tri', '/quan-tri?tab=moderation', '/thong-bao', '/dong-gop']) {
        await page.goto(`${baseUrl}${route}`);
        await page.waitForTimeout(200);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        assert.equal(overflow, false, `Unexpected horizontal overflow at ${width}px on ${route}`);
      }
    }

    assert.deepEqual(pageErrors, []);
    console.log('PASS: SignUp (USER vs BUSINESS KYB/KYC), Contribute, Quick-Edit & Approve, review_media, approved-history, Report Hidden, Notifications with reason, and Tabbed Admin Workspace verified!');
  } finally {
    await browser.close();
  }
} finally {
  vite.kill();
}
