import { chromium } from 'playwright-core';

const password = process.env.BIZCHAT_ADMIN_PASSWORD;
const mobileNumber = process.env.BIZCHAT_ADMIN_MOBILE || '9995764088';
const companyName = process.env.BIZCHAT_COMPANY_NAME || 'Jaab Family';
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

  await page.goto(webUrl, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Mobile number').waitFor();
  await page.screenshot({ path: '/tmp/bizchat-mobile-login.png', fullPage: true });

  if (password) {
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
    loginScreen: '/tmp/bizchat-mobile-login.png',
    ...(password && { userListScreen: '/tmp/bizchat-mobile-users.png' }),
    ...(password && { createUserScreen: '/tmp/bizchat-mobile-create-user.png' }),
    browserErrors,
  }));
} finally {
  await browser.close();
}
