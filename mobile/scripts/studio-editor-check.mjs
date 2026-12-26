import { chromium } from 'playwright-core';

const password = process.env.STUDIO_DEMO_PASSWORD;
if (!password) throw new Error('Set STUDIO_DEMO_PASSWORD for the local studio-demo account.');

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(8_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const heading = (name) => page.getByRole('heading', { name, exact: true });
  const suffix = new Date().toISOString();
  const instagramCaption = `Instagram editor demo ${suffix}`;
  const youtubeCaption = `YouTube editor demo ${suffix}`;

  await page.goto('http://127.0.0.1:8088');
  await page.getByRole('radio', { name: 'Username', exact: true }).click();
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill('studio-demo');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button('Sign in').click();
  await button('Social Media Studio').click();
  await button('New post').click();

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    button('Choose photo or video').click(),
  ]);
  await chooser.setFiles({
    name: 'editor-preview-sample.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nm9sAAAAASUVORK5CYII=', 'base64'),
  });
  await page.getByLabel('Post caption', { exact: true }).fill(`Shared demo caption ${suffix}`);
  await page.getByRole('checkbox', { name: 'Instagram @nexochat.demo', exact: true }).click();
  await page.getByLabel('Caption for @nexochat.demo', { exact: true }).fill(instagramCaption);
  await page.getByRole('checkbox', { name: 'YouTube @nexochat_demo', exact: true }).click();
  await page.getByLabel('Caption for @nexochat_demo', { exact: true }).fill(youtubeCaption);
  await button('Show post preview').click();
  await heading('YouTube preview').waitFor();
  await page.getByText(youtubeCaption, { exact: true }).and(page.locator('div')).waitFor();
  await button('Hide post preview').click();

  await page.setViewportSize({ width: 1440, height: 900 });
  await heading('YouTube preview').waitFor().catch(async (error) => {
    console.error(await page.locator('body').ariaSnapshot());
    throw error;
  });
  await button('@nexochat.demo').click();
  await heading('Instagram preview').waitFor();
  await page.getByText(instagramCaption, { exact: true }).and(page.locator('div')).waitFor();
  await button('Submit for review').click();
  await page.getByText('Destination versions submitted for review.', { exact: true }).waitFor();
  await button('Review queue').click();
  await button('Open review for editor-preview-sample.png').filter({ hasText: suffix }).click();
  await page.getByText(instagramCaption, { exact: true }).waitFor();
  await page.getByText(youtubeCaption, { exact: true }).waitFor();
  await button('Preview shared media').click();
  await page.getByLabel('editor-preview-sample.png', { exact: true }).waitFor();
  await button('Approve 2 destinations').click();
  await page.getByText('Demo Instagram · Approved', { exact: true }).waitFor();
  await button('Publish').click();
  await button('Open publication for editor-preview-sample.png').filter({ hasText: suffix }).click();
  await button('Schedule 2 destinations').click();
  const planned = new Date(Date.now() + 1_800_000);
  const localInput = new Date(planned.getTime() - planned.getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace('T', ' ');
  await page.getByLabel('Posting time (YYYY-MM-DD HH:mm)', { exact: true }).fill(localInput);
  await button('Confirm schedule').click();
  await button('Scheduled').click();
  await button('Open publication for editor-preview-sample.png').filter({ hasText: suffix }).waitFor();
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Editor, grouped review, batch approval, and shared scheduling verified against the local demo API.');
} finally {
  await browser.close();
}
