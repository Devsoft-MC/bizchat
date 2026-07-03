import { chromium } from 'playwright-core';

const password = process.env.BIZCHAT_ADMIN_PASSWORD;
const mobileNumber = process.env.BIZCHAT_ADMIN_MOBILE || '9995764088';
const companyName = process.env.BIZCHAT_COMPANY_NAME || 'Jaab Family';
const previewCompanyName = process.env.BIZCHAT_PREVIEW_COMPANY_NAME;
const mockAdmin = process.env.BIZCHAT_VISUAL_ADMIN === '1';
const webUrl = process.env.BIZCHAT_WEB_URL || 'http://localhost:8081';

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const browserErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') browserErrors.push(message.text());
  });

  if (mockAdmin) {
    const company = { id: '10000000-0000-0000-0000-000000000000', name: 'Jaab Family', slug: 'jaab', country: 'Saudi Arabia', timezone: 'Asia/Riyadh', logo_url: null };
    const admin = { id: '20000000-0000-0000-0000-000000000000', company_id: company.id, first_name: 'Super', last_name: 'Admin', employee_code: null, job_title: 'Administrator', mobile_number: '+966500000000', username: null, country_code: 'SA', timezone: 'Asia/Riyadh', email: null, role: 'super_admin', status: 'active', department_names: [], department_ids: [] };
    const user = { ...admin, id: '30000000-0000-0000-0000-000000000000', first_name: 'Divya', last_name: 'Manoj', job_title: 'Manager', mobile_number: '+919956564088', role: 'user', department_names: ['Management'] };
    await page.addInitScript(({ tokenKey, companyKey, companyValue }) => {
      window.localStorage.setItem(tokenKey, 'visual-check-token');
      window.localStorage.setItem(companyKey, JSON.stringify(companyValue));
    }, { tokenKey: 'bizchat_admin_token', companyKey: 'bizchat_last_company', companyValue: company });
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const body = path.endsWith('/auth/me')
        ? { user: admin }
        : path.endsWith('/companies/current')
          ? { company }
          : path.endsWith('/users')
            ? { users: [admin, user] }
            : {};
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
  }

  if (previewCompanyName) {
    await page.addInitScript((name) => {
      window.localStorage.setItem('bizchat_last_company', JSON.stringify({
        id: '00000000-0000-0000-0000-000000000000',
        name,
        slug: 'visual-check',
        country: null,
        timezone: 'UTC',
        logo_url: null,
      }));
    }, previewCompanyName);
  }

  await page.goto(webUrl, { waitUntil: 'domcontentloaded' });
  if (mockAdmin) {
    const usersTitle = page.getByText('Users', { exact: true });
    await usersTitle.waitFor();
    const refreshButton = page.getByRole('button', { name: 'Refresh users' });
    const [titleBox, refreshBox] = await Promise.all([usersTitle.boundingBox(), refreshButton.boundingBox()]);
    if (!titleBox || titleBox.height > 50) throw new Error(`Users title wrapped incorrectly: ${JSON.stringify(titleBox)}`);
    if (!refreshBox || refreshBox.y > 340) throw new Error(`Users header is too tall: ${JSON.stringify(refreshBox)}`);
    await page.screenshot({ path: '/tmp/bizchat-mobile-users.png', fullPage: true });
  } else {
    await page.getByLabel('Mobile number').waitFor();
  }
  if (previewCompanyName) {
    await page.getByText(`${previewCompanyName} Communication`, { exact: true }).waitFor();
  }
  if (!mockAdmin) {
    if (await page.getByText('Admin sign in', { exact: true }).count()) throw new Error('Legacy Admin sign in heading is still visible');
    if (await page.getByText('Username', { exact: true }).count()) throw new Error('Username selector is still visible');
    await page.screenshot({ path: '/tmp/bizchat-mobile-login.png', fullPage: true });
  }

  if (password && !mockAdmin) {
    await page.getByLabel('Mobile number').fill(mobileNumber);
    await page.getByRole('textbox', { name: 'Password' }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    const companyChoice = page.getByRole('button', { name: `Continue with ${companyName}` });
    if (await companyChoice.isVisible()) await companyChoice.click();
    await page.getByText('Users', { exact: true }).waitFor();

    await page.getByText('Mrudul Chendran', { exact: true }).waitFor();
    await page.screenshot({ path: '/tmp/bizchat-mobile-users.png', fullPage: true });

    await page.getByRole('button', { name: 'Add user' }).click();
    await page.getByLabel('First name').waitFor();

    await page.screenshot({ path: '/tmp/bizchat-mobile-create-user.png', fullPage: true });
  }
  console.log(JSON.stringify({
    ...(!mockAdmin && { loginScreen: '/tmp/bizchat-mobile-login.png' }),
    ...((password || mockAdmin) && { userListScreen: '/tmp/bizchat-mobile-users.png' }),
    ...(password && !mockAdmin && { createUserScreen: '/tmp/bizchat-mobile-create-user.png' }),
    browserErrors,
  }));
} finally {
  await browser.close();
}
