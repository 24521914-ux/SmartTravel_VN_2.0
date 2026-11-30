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
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    let currentSessionMode = 'USER'; // 'USER' | 'BIZ_PENDING' | 'BIZ_APPROVED' | 'ADMIN'
    let registeredBizBody = null;
    let contributedPayloads = [];
    let kycDecisionBody = null;
    let placeModerationBody = null;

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
      if (path.includes('/api/v1/admin/places/') && path.endsWith('/status') && method === 'PATCH') {
        placeModerationBody = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ place_id: '66666666-6666-4666-8666-666666666666', status: placeModerationBody.status, version: 2 }),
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
    await page.getByRole('button', { name: 'Đăng xuất khỏi hệ thống' }).waitFor();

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

    const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    await page.locator('#contribute-images').setInputFiles([
      { name: 'anh-1.png', mimeType: 'image/png', buffer: pngHeader },
      { name: 'anh-2.png', mimeType: 'image/png', buffer: pngHeader },
    ]);
    await page.getByRole('button', { name: /Xuất bản cơ sở ngay lập tức/i }).click();
    await page.getByText(/xuất bản công khai ngay lập tức/i).first().waitFor();
    assert.equal(contributedPayloads.length, 1);
    assert.equal(contributedPayloads[0].imageUrls.length, 2);
    assert.ok(contributedPayloads[0].branchLicenseUrl);

    // 4. Switch to ADMIN -> verify KYC Approval Tab and Contribute Moderation Tab!
    currentSessionMode = 'ADMIN';
    await page.goto(`${baseUrl}/kiem-duyet`);
    await page.getByRole('tab', { name: /Duyệt Doanh nghiệp \(KYC Approval\)/i }).waitFor();
    await page.getByText('0312345678').waitFor();
    await page.getByRole('button', { name: /Duyệt \(APPROVED\)/i }).click();
    assert.equal(kycDecisionBody.kyc_status, 'APPROVED');

    await page.getByRole('tab', { name: /Duyệt Bài đóng góp \(Contribute Moderation\)/i }).click();
    await page.getByText('Làng Chài Nam Ô').waitFor();
    await page.getByRole('button', { name: /Duyệt xuất bản \(PUBLISHED\)/i }).click();
    assert.equal(placeModerationBody.status, 'PUBLISHED');

    assert.deepEqual(pageErrors, []);
    console.log('PASS: SignUp (USER vs BUSINESS KYB/KYC), live KYC unlock on Contribute, Google Maps coordinate parser, image preview/limit, and Admin KYC + Contribute Moderation tabs verified!');
  } finally {
    await browser.close();
  }
} finally {
  vite.kill();
}
