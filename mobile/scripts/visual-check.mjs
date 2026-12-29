import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';

const password = process.env.BIZCHAT_ADMIN_PASSWORD;
const mobileNumber = process.env.BIZCHAT_ADMIN_MOBILE || '9995764088';
const companyName = process.env.BIZCHAT_COMPANY_NAME || 'Jaab Family';
const previewCompanyName = process.env.BIZCHAT_PREVIEW_COMPANY_NAME;
const mockAdmin = process.env.BIZCHAT_VISUAL_ADMIN === '1';
const mockReview = process.env.BIZCHAT_VISUAL_REVIEW === '1';
const mockDashboard = process.env.BIZCHAT_VISUAL_DASHBOARD === '1';
const mockDelivery = process.env.BIZCHAT_VISUAL_DELIVERY === '1';
const mockStudioHome = mockDelivery || mockDashboard || mockReview || process.env.BIZCHAT_VISUAL_STUDIO_HOME === '1';
const mockPaidPromotion = Boolean(process.env.BIZCHAT_PAID_PROMOTION_PREVIEW);
const mockStudio = process.env.BIZCHAT_VISUAL_STUDIO === '1' || mockStudioHome || mockPaidPromotion;
const mockCompanySwitch = process.env.BIZCHAT_VISUAL_COMPANY_SWITCH === '1';
const mockGroup = process.env.BIZCHAT_VISUAL_GROUP === '1';
const mockPeople = process.env.BIZCHAT_VISUAL_PEOPLE === '1';
const mockWorkspace = process.env.BIZCHAT_VISUAL_WORKSPACE === '1';
const mockCalendar = process.env.BIZCHAT_VISUAL_CALENDAR === '1';
const mockCalls = process.env.BIZCHAT_VISUAL_CALLS === '1';
const mockInbox = process.env.BIZCHAT_VISUAL_INBOX === '1';
const mockSettings = process.env.BIZCHAT_VISUAL_SETTINGS === '1';
const mockIncomingCall = process.env.BIZCHAT_VISUAL_INCOMING_CALL === '1' || mockCompanySwitch;
const mockVoice = process.env.BIZCHAT_VISUAL_VOICE === '1';
const mockChatOffline = process.env.BIZCHAT_VISUAL_CHAT_OFFLINE === '1';
const mockChat = process.env.BIZCHAT_VISUAL_CHAT === '1' || mockChatOffline || mockVoice;
const mockInstagram = process.env.BIZCHAT_VISUAL_INSTAGRAM === '1';
const mockCompanyAdmin = process.env.BIZCHAT_VISUAL_COMPANY_ADMIN === '1' || mockInstagram;
const mockLogin = process.env.BIZCHAT_VISUAL_LOGIN === '1';
const mockAuthenticated = mockStudio || mockCompanyAdmin || mockAdmin || mockGroup || mockChat || mockPeople || mockWorkspace || mockCalendar || mockCalls || mockInbox || mockSettings || mockIncomingCall;
const webUrl = process.env.BIZCHAT_WEB_URL || 'http://localhost:8081';
const voiceFixture = mockVoice ? await readFile(new URL('../assets/sounds/incoming-ring.wav', import.meta.url)) : null;

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});

try {
  const page = await browser.newPage({ viewport: { width: Number(process.env.BIZCHAT_VISUAL_WIDTH || (mockInstagram ? 1440 : 390)), height: Number(process.env.BIZCHAT_VISUAL_HEIGHT || 844) }, deviceScaleFactor: 1,
    ...((mockStudio || mockInstagram) && { timezoneId: 'UTC', serviceWorkers: 'block' }) });
  const browserErrors = [];
  const otherCompanyId = '11000000-0000-0000-0000-000000000000';
  const callResponses = [];
  let removedStudioAccount = false;
  let removedStudioDraft = false;
  let studioDestination;
  page.on('console', (message) => {
    const expectedMockRealtimeFailure = mockAuthenticated && message.text().includes('WebSocket connection');
    if (message.type() === 'error' && !expectedMockRealtimeFailure) browserErrors.push(message.text());
  });

  if (mockAuthenticated || mockLogin) {
    const company = { id: '10000000-0000-0000-0000-000000000000', name: 'Jaab Family', slug: 'jaab', country: 'Saudi Arabia', timezone: 'Asia/Riyadh', logo_url: null };
    const admin = { id: '20000000-0000-0000-0000-000000000000', company_id: company.id, first_name: 'Super', last_name: 'Admin', employee_code: null, job_title: 'Administrator', mobile_number: '+966500000000', username: null, country_code: 'SA', timezone: 'Asia/Riyadh', email: null, role: 'super_admin', status: 'active', department_names: [], department_ids: [], is_online: false, last_seen_at: '2026-07-03T08:00:00.000Z' };
    const user = { ...admin, id: '30000000-0000-0000-0000-000000000000', first_name: 'Divya', last_name: 'Manoj', job_title: 'Manager', mobile_number: '+919956564088', role: 'user', department_names: ['Management'] };
    const colleague = { ...user, id: '40000000-0000-0000-0000-000000000000', first_name: 'Arun', last_name: 'Kumar', job_title: 'Coordinator', is_online: !mockChatOffline, last_seen_at: mockChatOffline ? '2026-07-03T08:00:00.000Z' : null };
    const manager = { ...user, first_name: 'Meera', role: 'company_admin' };
    const customer = { id: otherCompanyId, name: 'Harbor Cafe', slug: 'harbor-cafe', country: 'India', timezone: 'Asia/Kolkata', status: 'active', enabled: false, is_platform: false, staff_count: 4, department_count: 2, post_count: 3, admin_name: 'Meera Nair' };
    let loginBody = null;
    let groupCreated = false;
    let createdMeeting = null;
    const studioAccount = { id: 'test-account', platform: 'instagram', display_name: 'Studio test', handle: 'studio.test',
      grants: [{ userId: user.id, role: 'publisher' }] };
    studioDestination = { ...studioAccount, id: 'test-destination', post_id: 'test-post', account_id: studioAccount.id, caption: 'Preview caption',
      status: 'approved', version: 1, media_name: 'preview.png', scheduled_at: null, published_at: null };
    const demoTime = (hour) => new Date(Date.UTC(2026, 11, 29, hour)).toISOString();
    if (mockDelivery) await page.clock.install();
    let deliveryReads = 0;
    if (mockDelivery) Object.assign(studioDestination, { promotion_mode:'paid', has_meta_ad:true,
      media_type:'video/mp4', media_name:'campaign.mp4', reel_preparation:'ready', caption:'Winter Reel' });
    if (mockDashboard) {
      studioAccount.connection_status = 'connected';
      studioAccount.grants.push({ userId: user.id, role: 'editor' });
      await page.clock.setFixedTime(new Date(demoTime(9)));
      createdMeeting = { id: 'meet', title: 'Marketing meeting', starts_at: demoTime(13), status: 'scheduled', duration_minutes: 30, participants: [] };
    }
    if (mockReview) Object.assign(studioDestination, {
      status: 'in_review', can_approve: true, can_auto_publish: true, media_type: 'video/mp4', media_name: 'reel.mp4',
      review_plan: { mode: 'paid', scheduledAt: null, account: '501', page: 'demo', currency: 'INR',
        budgetMinor: 9339, query: 'Kochi', location: { name: 'Kochi', region: 'Kerala', countryName: 'India', countryCode: 'IN', type: 'city', key: '123' } },
    });
    if (mockPaidPromotion) studioDestination.promotion_mode = 'organic';
    const studioDraft = { id: 'removable-draft', created_by: user.id, status: 'draft', caption: 'Draft preview',
      media_name: 'draft-preview.png', media_type: 'image/png', cursor_time: new Date().toISOString() };
    if (mockStudio || mockInstagram) await page.routeWebSocket('**/*', (socket) => socket.close());
    if (!mockLogin) await page.addInitScript(({ tokenKey, companyKey, companyValue }) => {
      window.localStorage.setItem(tokenKey, 'visual-check-token');
      window.localStorage.setItem(companyKey, JSON.stringify(companyValue));
    }, { tokenKey: 'bizchat_admin_token', companyKey: 'bizchat_last_company', companyValue: company });
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      if (mockLogin && path.endsWith('/auth/login')) {
        loginBody = route.request().postDataJSON();
        await route.fulfill({ json: { requiresCompanySelection: true, selectionToken: 'choose', companies: [
          { id: company.id, name: company.name, slug: company.slug, role: 'user', studioEnabled: true },
          { id: otherCompanyId, name: 'Harbor Cafe', slug: 'harbor-cafe', role: 'company_admin', studioEnabled: false },
        ] } });
        return;
      }
      if (mockLogin && path.endsWith('/auth/select-company')) {
        if (loginBody?.identifier !== '+966536547919') throw new Error(`Unexpected sign-in number ${loginBody?.identifier}`);
        await route.fulfill({ json: { token: 'chosen-token', user } });
        return;
      }
      if (mockAdmin && path.startsWith('/api/studio/companies')) {
        if (method === 'PATCH') Object.assign(customer, route.request().postDataJSON());
        await route.fulfill({ json: method === 'PATCH' ? { company: customer } : { companies: [{ ...customer, id: company.id, name: company.name, is_platform: true }, customer] } });
        return;
      }
      if (mockAdmin && path === '/api/studio') {
        await route.fulfill({ json: { company: { ...company, enabled: false }, userId: admin.id, roles: [], canManageCompanies: true, canManageMembers: false, canAccessWorkspace: false, canCreate: false, canReview: false, canPublish: false, translationProviders: null, translationLanguages: {} } });
        return;
      }
      if (mockCompanyAdmin && path === '/api/studio') {
        await route.fulfill({ json: { company: { ...company, enabled: true }, userId: user.id, roles: [], canManageCompanies: false, canManageMembers: true, canAccessWorkspace: true, canCreate: true, canReview: true, canPublish: true, translationProviders: { openai: false, mayura: false }, translationLanguages: {} } });
        return;
      }
      if ((mockStudio || mockCompanyAdmin) && path.startsWith('/api/studio')) {
        if (mockDelivery && path.endsWith('/paid-promotion/ad-review')) {
          if (method !== 'GET') throw Error('Unexpected delivery write');
          const dimension = new URL(route.request().url()).searchParams.get('dimension');
          if (dimension) {
            const labels = {daily:['2026-12-28','2026-12-29'],age:['18–24','25–34'],gender:['Female','Male'],region:['Kerala','Tamil Nadu']};
            return route.fulfill({json:{report:{dimension,partial:false,rows:labels[dimension].map((label,i)=>({
              label,reach:i?1200:750, impressions:i?1500:850
            }))}}});
          }
          if (path.includes('/second-ad/')) return route.fulfill({json:{review:{campaignId:'761',adId:'764',effectiveStatus:'PAUSED',
            checkedAt:demoTime(17),budgetMinor:10000,remainingMinor:10000,spend:0,reach:0,impressions:0,clicks:0,currency:'INR'}}});
          deliveryReads++;
          if (deliveryReads === 3) return route.fulfill({status:502,json:{error:{message:'Unavailable'}}});
          return route.fulfill({json:{review:{campaignId:'711', adId:'714', effectiveStatus:'ACTIVE',
            checkedAt:demoTime(deliveryReads===1?17:22), startsAt:demoTime(4), endsAt:demoTime(21),
            clicks:47, reactions:53, shares:5, videoViews:870, budgetMinor:10000, remainingMinor:2950, spend:70.50, reach:1800, impressions:2350, currency:'INR'}}});
        }
        if (mockInstagram && path.endsWith('/instagram/connect')) {
          await route.fulfill({ json: { url: new URL('/instagram-connect?code=mock-code&state=mock-state', webUrl).href } });
          return;
        }
        if (mockInstagram && path === '/api/studio/instagram/complete') {
          const { code, state } = route.request().postDataJSON();
          if (code !== 'mock-code' || state !== 'mock-state') throw new Error('Unexpected Instagram callback');
          studioAccount.connection_status = 'connected';
          studioDestination.can_auto_publish = true;
          await route.fulfill({ json: { accountId: studioAccount.id, username: studioAccount.handle } });
          return;
        }
        if (mockInstagram && method === 'DELETE' && path === `/api/studio/social-accounts/${studioAccount.id}`) {
          removedStudioAccount = true;
          await route.fulfill({ status: 204 });
          return;
        }
        if (mockInstagram && method === 'DELETE' && path === `/api/studio/posts/${studioDraft.id}`) {
          if (route.request().postDataJSON().version !== studioDraft.cursor_time) throw new Error('Draft removal used the wrong version');
          removedStudioDraft = true;
          await route.fulfill({ status: 204 });
          return;
        }
        if (mockReview && path.endsWith('/review') && method === 'POST') {
          const body = route.request().postDataJSON();
          if (body.action !== 'approve' || body.authorizeMinor !== 9339 || !body.outsideSpecialCategories ||
              !body.plan.scheduledAt || body.caption !== 'Reviewed Reel') throw new Error('Unexpected review decision');
          Object.assign(studioDestination, { status: 'approved', version: 2, scheduled_at: body.plan.scheduledAt });
          return route.fulfill({ json: { id: studioDestination.id } });
        }
        const data = {
          '/api/studio': { company: { ...company, enabled: true }, userId: user.id, roles: mockStudioHome ? ['editor', 'approver'] : [], canManageMembers: mockReview || mockDelivery,
            canManageCompanies: false, canAccessWorkspace: true, canCreate: mockStudioHome, canReview: mockStudioHome, canPublish: true,
            translationProviders: mockStudio ? { openai: false, mayura: false } : null, translationLanguages: {} },
          '/api/studio/posts': { posts: mockInstagram && !removedStudioDraft ? [studioDraft] : [], hasMore: false },
          '/api/studio/social-accounts': { accounts: removedStudioAccount ? [] : [studioAccount], instagramAvailable: mockInstagram },
          '/api/studio/members': { members: [] },
          '/api/studio/meta-ads': {
            configured: false,
            connection: { connected: false, expired: false, permissions: [], expiresAt: null, connectedAt: null },
            accounts: [],
          },
          '/api/studio/post-destinations': { destinations: mockDashboard ? [
            studioDestination,
            ...[0,1].map(position => ({ ...studioDestination, id:'slide'+position, post_id:'story'+position,
              status:'in_review', can_approve:true, caption:'Story '+(position+1)+' of 2',
              review_plan:{ mode:'organic', storyId:'set', position, count:2, scheduledAt:demoTime(12) } })),
            { ...studioDestination, id:'scheduled',post_id:'ig',media_type:'video/mp4',scheduled_at:demoTime(11), auto_publish:true },
            { ...studioDestination, id:'pending',post_id:'fb',platform:'facebook',status:'in_review',can_approve:true,review_plan:{ mode:'organic', scheduledAt:demoTime(15) } },
            { ...studioDestination, id:'older',post_id:'old',status:'published',published_at:demoTime(8),caption:'Published earlier' },
            { ...studioDestination, id:'paid',post_id:'ad',promotion_mode:'paid',caption:'Old campaign' },
          ] : mockDelivery ? [studioDestination,{...studioDestination,id:'second-ad',platform:'facebook',media_name:'second.mp4'}] : [studioDestination] },
          '/api/studio/post-destinations/test-destination/paid-promotion': { brief: null, approval: null },
          '/api/studio/post-destinations/test-destination/paid-promotion/accounts': { accounts: [] },
        };
        if (method === 'PATCH' && path === '/api/studio/post-destinations/test-destination') {
          const { action, version, scheduledAt, liveUrl, autoPublish } = route.request().postDataJSON();
          if (version !== studioDestination.version) throw new Error('Unexpected destination version');
          if (action === 'schedule') Object.assign(studioDestination, { scheduled_at: scheduledAt, auto_publish: autoPublish });
          else if (action === 'set_promotion_mode' && mockPaidPromotion) studioDestination.promotion_mode = route.request().postDataJSON().promotionMode;
          else if (action === 'cancel_schedule') studioDestination.scheduled_at = null;
          else if (action === 'publish_manually') Object.assign(studioDestination, {
            status: 'published_manually', live_url: liveUrl, published_at: new Date().toISOString(),
          });
          else throw new Error(`Unexpected Studio action ${action}`);
          studioDestination.version += 1;
          await route.fulfill({ json: { id: studioDestination.id } });
          return;
        }
        await route.fulfill({ json: data[path] ?? {} });
        return;
      }
      if (mockVoice && path.endsWith('/attachments/85000000-0000-0000-0000-000000000000') && method === 'GET') {
        if (route.request().headers().authorization !== 'Bearer visual-check-token') throw new Error('Voice message request is missing authentication');
        await route.fulfill({ status: 200, contentType: 'audio/wav', body: voiceFixture });
        return;
      }
      if (mockCompanySwitch && path.endsWith('/auth/switch-company')) {
        const { companyId, password } = route.request().postDataJSON();
        if (companyId !== otherCompanyId) throw new Error('Unexpected organization switch');
        await route.fulfill(password === 'correct-password'
          ? { json: { token: 'other-company-token', user: { ...user, company_id: otherCompanyId } } }
          : { status: 403, json: { error: { code: 'company_not_available', message: 'The password is incorrect.' } } });
        return;
      }
      if (mockCompanySwitch && /\/calls\/[^/]+\/(respond|end)$/.test(path)) callResponses.push(route.request().headers().authorization);
      if (mockGroup && path.endsWith('/conversations/groups') && method === 'POST') groupCreated = true;
      const group = { id: '50000000-0000-0000-0000-000000000000', group_id: '60000000-0000-0000-0000-000000000000', conversation_type: 'group', title: 'Operations', group_name: 'Operations', group_description: 'Daily coordination', member_count: 3, created_at: new Date().toISOString(), last_message_at: null };
      const body = path.endsWith('/auth/me')
        ? { user: (mockStudio || mockGroup || mockChat || mockPeople || mockWorkspace || mockCalendar || mockCalls || mockInbox || mockSettings || mockIncomingCall || mockLogin) ? user : mockCompanyAdmin ? manager : admin }
        : path.endsWith('/companies/current')
          ? { company }
          : path.endsWith('/users/directory')
            ? { users: [admin, colleague] }
          : path.endsWith('/conversations/groups') && method === 'POST'
            ? { conversation: group }
          : mockChat && path.endsWith('/conversations/direct') && method === 'POST'
            ? { conversation: { id: '70000000-0000-0000-0000-000000000000', created_at: new Date().toISOString(), last_message_at: new Date().toISOString(), participant: colleague } }
          : path.endsWith('/conversations')
            ? { conversations: groupCreated ? [{ ...group, last_message_id: null, last_message_sender_id: null, last_message_type: null, last_message_content: null, unread_count: 0, participant_id: null, participant_first_name: null, participant_last_name: null, participant_job_title: null, participant_profile_photo_url: null }] : (mockInbox || mockWorkspace) ? [{ id: '70000000-0000-0000-0000-000000000000', conversation_type: 'direct', title: 'Arun Kumar', participant_id: colleague.id, participant_first_name: colleague.first_name, participant_last_name: colleague.last_name, participant_job_title: colleague.job_title, participant_profile_photo_url: null, participant_is_online: true, participant_last_seen_at: null, last_message_id: '84000000-0000-0000-0000-000000000000', last_message_sender_id: colleague.id, last_message_type: 'text', last_message_content: 'Can we review the plan today?', last_message_at: '2026-07-04T08:15:00.000Z', unread_count: 2 }] : [] }
          : path.includes('/conversations/') && path.endsWith('/messages')
            ? { messages: mockChat ? [
              { id: '81000000-0000-0000-0000-000000000000', conversation_id: '70000000-0000-0000-0000-000000000000', sender_id: user.id, message_type: 'text', content: 'Sent message', edited_at: null, created_at: '2026-07-03T09:00:00.000Z', delivery_status: 'sent', attachments: [] },
              { id: '82000000-0000-0000-0000-000000000000', conversation_id: '70000000-0000-0000-0000-000000000000', sender_id: user.id, message_type: 'text', content: 'Delivered message', edited_at: null, created_at: '2026-07-03T09:01:00.000Z', delivery_status: 'delivered', attachments: [] },
              { id: '83000000-0000-0000-0000-000000000000', conversation_id: '70000000-0000-0000-0000-000000000000', sender_id: user.id, message_type: 'text', content: 'Read message', edited_at: null, created_at: '2026-07-03T09:02:00.000Z', delivery_status: 'read', attachments: [] },
              ...(mockVoice ? [{ id: '84000000-0000-0000-0000-000000000001', conversation_id: '70000000-0000-0000-0000-000000000000', sender_id: colleague.id, message_type: 'audio', content: null, edited_at: null, created_at: '2026-07-03T09:03:00.000Z', delivery_status: null, attachments: [{ id: '85000000-0000-0000-0000-000000000000', file_name: 'voice-message.wav', mime_type: 'audio/wav', file_size: voiceFixture.length }] }] : []),
            ] : [] }
          : path.endsWith('/calls/history')
            ? { calls: mockDashboard ? [{ id:'missed',created_by:colleague.id,created_at:demoTime(8),status:'missed' }] : mockCalls ? [{ id: '91000000-0000-0000-0000-000000000000', conversation_id: '70000000-0000-0000-0000-000000000000', created_by: user.id, call_type: 'video', status: 'ended', participant_status: 'accepted', caller_first_name: user.first_name, caller_last_name: user.last_name, started_at: '2026-07-12T08:00:00.000Z', ended_at: '2026-07-12T08:12:30.000Z', end_reason: 'completed', created_at: '2026-07-12T08:00:00.000Z' }, { id: '92000000-0000-0000-0000-000000000000', conversation_id: '70000000-0000-0000-0000-000000000000', created_by: colleague.id, call_type: 'audio', status: 'missed', participant_status: 'missed', caller_first_name: colleague.first_name, caller_last_name: colleague.last_name, started_at: null, ended_at: null, end_reason: 'unanswered', created_at: '2026-07-11T09:30:00.000Z' }] : [] }
          : path.includes('/meetings/') && method === 'PUT'
            ? (() => {
              const input = route.request().postDataJSON();
              createdMeeting = { ...createdMeeting, title: input.title, starts_at: input.startsAt, duration_minutes: input.durationMinutes, notes: input.notes, updated_at: new Date().toISOString() };
              return { meeting: createdMeeting };
            })()
          : path.endsWith('/meetings') && method === 'POST'
            ? (() => {
              const input = route.request().postDataJSON();
              createdMeeting = { id: '93000000-0000-0000-0000-000000000000', company_id: company.id, organizer_id: user.id, title: input.title, starts_at: input.startsAt, duration_minutes: input.durationMinutes, notes: input.notes, status: 'scheduled', organizer_first_name: user.first_name, organizer_last_name: user.last_name, participants: [{ id: colleague.id, first_name: colleague.first_name, last_name: colleague.last_name, job_title: colleague.job_title, status: 'invited' }], created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
              return { meeting: createdMeeting };
            })()
          : path.endsWith('/meetings')
            ? { meetings: createdMeeting ? [createdMeeting] : [] }
          : path.endsWith('/calls/incoming') && mockIncomingCall
            ? { call: { id: '90000000-0000-0000-0000-000000000000', company_id: mockCompanySwitch ? otherCompanyId : company.id, company_name: 'Sri Vallavan Finance', company_slug: 'finance', conversation_id: '70000000-0000-0000-0000-000000000000', group_id: null, group_name: null, created_by: colleague.id, call_type: 'audio', status: 'ringing', caller_first_name: 'Marcus', caller_last_name: 'Reeves', created_at: new Date().toISOString() } }
          : path.endsWith('/calls/incoming')
            ? { call: null }
          : path.includes('/users/') && method === 'PATCH'
            ? { user: { ...user, role: route.request().postDataJSON()?.role || user.role } }
          : path.includes('/users/') && method === 'DELETE'
            ? { deleted: true, userId: user.id }
          : path.endsWith('/departments')
            ? { departments: [{ id: 'd1', name: 'Management', description: null, status: 'active' }] }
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
  const mobileStudio = page.viewportSize().width < 900;
  const openContent = async (name) => {
    for (const label of ['My Content', name]) await page.getByRole('button', { name: label, exact: true }).click();
  };
  if (mockInstagram) {
    const button = (name) => page.getByRole('button', { name, exact: true });
    page.setDefaultTimeout(10_000);
    await button('Social accounts').click();
    await button('Connect Instagram').click();
    await page.getByText('Connected @studio.test for automatic publishing.', { exact: true }).waitFor();
    await button('Reconnect Instagram').waitFor();
    if (new URL(page.url()).search) throw new Error('Instagram callback left its authorization code in the URL');
    if (process.env.BIZCHAT_INSTAGRAM_PREVIEW) await page.screenshot({ path: process.env.BIZCHAT_INSTAGRAM_PREVIEW });
    await button('Ready to publish').click();
    await button('Open publication for preview.png').click();
    await button('Post manually').waitFor();
    if (await button('Choose paid promotion').count()) throw new Error('Paid promotion was offered without API support');
    await button('Schedule post').click();
    const planned = new Date(Date.now() + 300_000).toISOString().slice(0, 16);
    await page.getByLabel('Posting date and time').fill(planned);
    if (process.env.BIZCHAT_SCHEDULE_PREVIEW) await page.screenshot({ path: process.env.BIZCHAT_SCHEDULE_PREVIEW, fullPage: true });
    await button('Confirm schedule').click();
    await page.getByText('Automatic posting planned for', { exact: false }).waitFor();
    await button('Content calendar').click();
    await page.getByText('Posting times in Asia/Riyadh').waitFor();
    await button('Month').click();
    await button('Week').click();
    await button('Agenda').click();
    const event = page.getByRole('button').filter({ hasText: 'Preview caption' });
    if (!(await event.count())) await button('Next period').click();
    await event.click();
    await button('Reschedule post').waitFor();
    await button('Cancel schedule').click();
    await page.getByText('No posts in this period.').waitFor();
    Object.assign(studioDestination, { media_type: 'video/mp4', media_name: 'preview.mp4', reel_preparation: 'preparing' });
    await button('Ready to publish').click();
    await button('Open publication for preview.mp4').click();
    await page.getByText('Studio is preparing the video for Instagram.', { exact: true }).waitFor();
    await button('Schedule post').click();
    await page.getByText('This will publish as a reel on Instagram.', { exact: true }).waitFor();
    await page.getByLabel('Posting date and time').fill(planned);
    await button('Confirm schedule').click();
    await page.getByText('Studio is preparing the Reel. It will publish once the video is ready and the scheduled time has arrived.', { exact: true }).waitFor();
    if (process.env.BIZCHAT_REEL_PREVIEW) await page.screenshot({ path: process.env.BIZCHAT_REEL_PREVIEW, fullPage: true });
    Object.assign(studioDestination, { reel_preparation: 'ready' });
    await button('Refresh posts').click();
    await page.getByText('Studio is preparing the Reel.', { exact: false }).waitFor({ state: 'hidden' });
    await button('Cancel schedule').click();
    await button('Social accounts').click();
    await button('Remove @studio.test from Studio').click();
    if (process.env.BIZCHAT_REMOVAL_PREVIEW) await page.screenshot({ path: process.env.BIZCHAT_REMOVAL_PREVIEW, fullPage: true });
    await button('Keep account').click();
    if (removedStudioAccount) throw new Error('Canceling removal deleted the account');
    await button('Remove @studio.test from Studio').click();
    await button('Confirm removal').click();
    await page.getByText('Removed @studio.test from Studio.', { exact: true }).waitFor();
    await page.getByText('0 accounts', { exact: true }).waitFor();
    if (!removedStudioAccount) throw new Error('Account removal did not reach the API');
    await button('My drafts').click();
    await button('Edit & choose accounts').click();
    await button('Remove draft').click();
    if (process.env.BIZCHAT_DRAFT_REMOVAL_PREVIEW) await page.screenshot({ path: process.env.BIZCHAT_DRAFT_REMOVAL_PREVIEW, fullPage: true });
    await button('Keep draft').click();
    if (removedStudioDraft) throw new Error('Canceling removal deleted the draft');
    await button('Remove draft').click();
    await button('Confirm removal').click();
    await page.getByText('Draft removed.', { exact: true }).waitFor();
    if (!removedStudioDraft) throw new Error('Draft removal did not reach the API');
    if (browserErrors.length) throw new Error(browserErrors.join('\n'));
    console.log('Instagram callback, scheduling, cancellation, account removal and draft removal passed.');
  } else if (mockDelivery) {
    page.setDefaultTimeout(8000);
    const button = name => page.getByRole('button',{name,exact:true});
    await button('My Content').click();
    await page.getByRole('heading',{name:'My Content',exact:true}).waitFor();
    if (mobileStudio) {
      const tabs = ['Home','Plan','Create','My Content','Team','More'];
      for (const name of tabs) {
        const bounds = await button(name).boundingBox();
        if (!bounds || bounds.width < 44 || bounds.x < -1 || bounds.x + bounds.width > page.viewportSize().width+1) throw Error(name+' tab does not fit');
      }
      await page.screenshot({path:'/tmp/nexo-my-content.png'});
    }
    await button('Ads').last().click();
    await button('Open publication for campaign.mp4').click();
    await page.getByText('Active',{exact:true}).waitFor();
    await page.getByText(/(4h 0m 0s|3h 59m \d+s) remaining/).waitFor();
    for (const number of ['1.31','2.00%','71%']) await page.getByText(number,{exact:true}).waitFor();
    await page.getByText(/30[.,]00/).waitFor();
    await page.getByText(/70[.,]50/).waitFor();
    if (await page.getByText(/planning only|Reel ready to schedule|Use organic posting/).count()) throw Error('Old planning controls shown');
    await page.getByText('Ad performance').waitFor();
    if (mobileStudio && await button('My Content').getAttribute('aria-current') !== 'page') throw Error('Content tab inactive');
    await page.waitForTimeout(400);
    await page.screenshot({path:'/tmp/nexo-meta-delivery.png'});
    await page.clock.fastForward(61000);
    await page.getByText('Ended',{exact:true}).waitFor();
    await page.clock.fastForward(61000);
    await page.getByText('Ended',{exact:true}).waitFor();
    await button('Detailed insights').click();
    await page.getByText('2026-12-29',{exact:true}).waitFor();
    for (const [name,example] of [['Age','18–24'],['Gender','Female'],['Region','Kerala']]) {
      await page.getByRole('tab',{name,exact:true}).click();
      await page.getByText(example,{exact:true}).waitFor();
    }
    await page.getByText('Detailed insights',{exact:true}).evaluate(el=>el.scrollIntoView({block:'start'}));
    await page.waitForTimeout(300);
    await page.screenshot({path:'/tmp/nexo-ad-insights.png'});
    if (browserErrors.length) throw Error(browserErrors.join('\n'));
    await button('Refresh performance').click();
    await page.getByText(/Live status unavailable/).waitFor();
    if (await page.getByText(/^(Active|Ended)$/).count()) throw Error('Stale status');
    if (browserErrors.length === 1 && browserErrors[0].includes('502 (Bad Gateway)')) browserErrors.pop();
    if (browserErrors.length) throw Error(browserErrors.join('\n'));
    await button('‹ Back to Ads').click();
    await button('Open publication for second.mp4').click();
    await page.getByText('Paused',{exact:true}).waitFor();
    if (/NaN|Infinity/.test(await page.locator('body').innerText())) throw Error('Invalid zero denominator');
    console.log('Per-ad selection, metrics, breakdowns, automatic refresh, completion and unavailable state passed.');
  } else if (mockDashboard) {
    page.setDefaultTimeout(6000);
    const button = name => page.getByRole('button',{name,exact:true});
    await page.getByText('Missed calls today').waitFor();
    await page.getByText('Instagram Reel',{exact:true}).waitFor();
    await page.getByText('Facebook post',{exact:true}).waitFor();
    await page.getByText('2 Stories · Instagram',{exact:true}).waitFor();
    await button('Pending approvals, 2').waitFor();
    await page.screenshot({path:'/tmp/bizchat-mobile-today.png'});
    await button('View Plan').click();
    await page.getByText('Marketing meeting').waitFor();
    if (await page.getByText(/Published earlier|Old campaign/).count()) throw new Error('History appeared in Plan');
    await page.screenshot({path:'/tmp/bizchat-mobile-plan.png'});
    await page.getByRole('tab',{name:'Stories',exact:true}).click();
    await page.getByText('2 Stories · Instagram',{exact:true}).waitFor();
    if (await page.getByText(/Marketing meeting|Instagram Reel/).count()) throw Error('Stories filter failed');
    await button('Create').click();
    await button('Story').click();
    await button('Instagram · Studio test').click();
    const photo = await readFile(new URL('../assets/favicon.png', import.meta.url));
    await page.locator('input[type=file]').setInputFiles(['first.png','second.png'].map(name=>({name,mimeType:'image/png',buffer:photo})));
    await button('Individual').click();
    await page.getByLabel('Story time 1').fill('2026-12-30T10:00');
    await page.getByLabel('Story time 2').fill('2026-12-30T11:00');
    await button('Down').click();
    await page.getByText('1. second.png').waitFor();
    await page.waitForTimeout(500);
    await page.screenshot({path:'/tmp/bizchat-mobile-story.png'});
    await button('Remove').first().click();
    if (await page.getByLabel('Story time 1').inputValue() !== '2026-12-30T11:00') throw Error('Wrong remaining time');
    await openContent('Ads');
    await page.getByText('Old campaign').waitFor();
    if (browserErrors.length) throw new Error(browserErrors.join('\n'));
    console.log('Today, Plan, Story grouping, filtering, reordering, timing, meetings and legacy ad passed.');
  } else if (mockReview) {
    page.setDefaultTimeout(7000);
    await page.getByRole('button', {name: /Pending approvals/}).waitFor();
    await page.screenshot({path:'/tmp/bizchat-home-actions.png'});
    await page.getByRole('button', {name: /Pending approvals/}).click();
    await page.getByRole('button', {name: 'Open review for reel.mp4'}).click();
    await page.getByLabel('Post caption', {exact: true}).fill('Reviewed Reel');
    await page.getByRole('button', {name: 'Schedule', exact: true}).click();
    const approve = page.getByRole('button', {name: /Approve & Schedule on Instagram.*93.39/});
    if (await approve.isEnabled()) throw new Error('Paid approval must require the category confirmation');
    await page.getByRole('checkbox', {name: /outside Meta/}).click();
    await approve.scrollIntoViewIfNeeded();
    await page.screenshot({path: '/tmp/bizchat-phase1-review.png'});
    await approve.click();
    await approve.waitFor({state:'detached'});
    if (studioDestination.status !== 'approved') throw new Error('No review request');
    console.log('Paid review and scheduling passed');
  } else if (mockStudioHome) {
    const button = (name) => page.getByRole('button', { name, exact: true });
    page.setDefaultTimeout(10_000);
    const heading = page.getByRole('heading', { name: /^Good (morning|afternoon|evening), Divya$/ });
    await heading.waitFor();
    if (mobileStudio) {
      await page.getByText("You're all caught up").waitFor();
      await page.screenshot({ path: '/tmp/bizchat-home-empty.png' });
      await button('View Plan').click();
      await button('Manage meetings').waitFor();
      await button('Team').click();
      await page.getByRole('tab',{name:'Chats',exact:true}).waitFor();
      await page.screenshot({path:'/tmp/bizchat-mobile-team.png'});
      await button('My Content').click();
      await button('Drafts').click();
      await button('‹ My Content').click();
      await button('More').click();
      await button('My Content').click();
      await button('Review').waitFor();
      await button('Team').click();
      for (const name of ['Groups','Calls','Chats']) await page.getByRole('tab',{name,exact:true}).click();
      await button('Create').click();
      await button('Meeting').click();
      await page.getByLabel('Meeting title',{exact:false}).first().waitFor();
      await button('Home').click();
      for (const [label, picker] of [['Video','Choose video'],['Post','Choose photo']]) {
        await button('Create').click();
        await button(label).waitFor();
        await page.waitForTimeout(450);
        await page.screenshot({path:'/tmp/bizchat-create-sheet.png'});
        await button(label).click();
        await button(picker).waitFor();
        await button('Home').click();
      }
      await openContent('Approved');
      await button('Open publication for preview.png').waitFor();
      await button('Home').click();
      await button('Create').click();
      await button('Post').click();
    } else {
    await button('0 Pending approvals').waitFor();
    await page.screenshot({ path: '/tmp/nexochat-studio-home.png', fullPage: true });
    for (const [shortcut, picker] of [['New image post', 'Choose photo'], ['New reel', 'Choose video'], ['Upload content', 'Choose photo or video']]) {
      await button(shortcut).click();
      await button(picker).waitFor();
      await button('Home').click();
    }
    for (const [shortcut, target] of [
      ['All chats', page.getByRole('button', { name: 'Start new chat', exact: true })],
      ['Start chat', page.getByRole('button', { name: 'Back to chats', exact: true })],
      ['Calls', page.getByText('Missed', { exact: true })],
      ['Open notifications', page.getByRole('radio', { name: 'Unread messages (0)' })],
      ['Schedule meeting', page.getByLabel('Meeting title', { exact: false })],
    ]) {
      await button(shortcut).last().click();
      await target.first().waitFor();
      if (shortcut === 'Open notifications') await page.getByRole('button', { name: /^(Back|Close)/ }).first().click();
      await button('Home').click();
      await heading.waitFor();
    }
    // A call must ring over Studio without discarding what is being written.
    await button('Upload content').click();
    }
    const draft = page.getByPlaceholder('Write a caption');
    await draft.fill('Half-written caption');
    let ringing = true;
    await page.route('**/calls/incoming', (route) => route.fulfill({ json: { call: ringing ? {
      id: '90000000-0000-0000-0000-000000000000', company_id: '10000000-0000-0000-0000-000000000000', company_name: 'Jaab Family', conversation_id: '70000000-0000-0000-0000-000000000000',
      group_id: null, group_name: null, created_by: '40000000-0000-0000-0000-000000000000', call_type: 'audio', status: 'ringing', caller_first_name: 'Arun', caller_last_name: 'Kumar', created_at: new Date().toISOString(),
    } : null } }));
    const decline = page.getByLabel('Decline call', { exact: true });
    await decline.waitFor();
    ringing = false;
    await decline.click();
    await decline.waitFor({ state: 'detached' });
    if (await draft.inputValue() !== 'Half-written caption') throw new Error('The call discarded the post being written');
    for (const [label, value] of [['Centre', 'center'], ['Align right', 'right'], ['Justify', 'justify'], ['Align left', 'left'], ['Centre', 'center']]) {
      await page.getByRole('radio', { name: label, exact: true }).click();
      const applied = await draft.evaluate((element) => getComputedStyle(element).textAlign);
      if (applied !== value) throw new Error(`${label} set the caption to ${applied}`);
    }
    await page.screenshot({ path: `/tmp/nexochat-editor-${page.viewportSize().width}.png` });
    if (browserErrors.length) throw new Error(browserErrors.join('\n'));
    console.log('Studio Home creation and Team shortcuts passed.');
  } else if (mockCompanySwitch) {
    page.setDefaultTimeout(10_000);
    const answer = page.getByLabel('Answer call', { exact: true });
    const password = page.getByLabel('Organization password', { exact: true });
    await answer.click();
    await page.getByRole('heading', { name: 'Open Sri Vallavan Finance', exact: true }).waitFor();
    await password.fill('wrong-password');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByText('The password is incorrect.', { exact: true }).waitFor();
    await page.screenshot({ path: '/tmp/nexochat-company-switch.png', fullPage: true });
    if (callResponses.length) throw new Error('The call was answered before the password was accepted');
    await password.fill('correct-password');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await password.waitFor({ state: 'detached' });
    for (let attempt = 0; attempt < 50 && !callResponses.length; attempt += 1) await page.waitForTimeout(100);
    if (callResponses[0] !== 'Bearer other-company-token') throw new Error('The call was not answered with the new session');

    await page.evaluate(() => window.localStorage.setItem('bizchat_admin_token', 'visual-check-token'));
    await page.reload();
    callResponses.length = 0;
    await page.getByLabel('Decline call', { exact: true }).click();
    await answer.waitFor({ state: 'detached' });
    await page.waitForTimeout(3_500);
    if (await answer.count() || await password.count() || callResponses.join() !== 'Bearer visual-check-token') throw new Error('Declining should not need the other organization password');
    console.log('Organization switch password checks passed.');
  } else if (mockPaidPromotion) {
    const button = (name) => page.getByRole('button', { name, exact: true });
    if (mobileStudio) await openContent('Approved'); else await button('1 Ready to publish').click();
    await button('Open publication for preview.png').click();
    await button('Choose paid promotion').click();
    await button('Configure paid campaign brief').click();
    await page.getByRole('heading', { name: 'Paid campaign planning brief' }).waitFor();
    if (await button('Post manually').count()) throw new Error('A paid destination offered manual organic posting');
    await button('Country: Select').click();
    await page.getByLabel('Search country').fill('India');
    const india = page.getByRole('radio', { name: 'India', exact: true });
    await india.waitFor();
    if (process.env.BIZCHAT_COUNTRY_PICKER_PREVIEW) await page.screenshot({ path: process.env.BIZCHAT_COUNTRY_PICKER_PREVIEW });
    await india.click();
    await button('Country: India').waitFor();
    await button('Objective: Awareness').click();
    await page.getByRole('radio', { name: 'Traffic', exact: true }).click();
    await button('Planning radius: No radius').click();
    await page.getByRole('radio', { name: '5 km', exact: true }).click();
    await button('Currency: Indian rupee (INR)').click();
    await page.getByRole('radio', { name: 'US dollar (USD)', exact: true }).click();
    await button('Call to action: Learn more').click();
    await page.getByRole('radio', { name: 'Shop now', exact: true }).click();
    await page.getByLabel('City or region').fill('Kerala');
    await page.getByLabel('Total budget').fill('25');
    const start = new Date(Date.now() + 86_400_000).toISOString().slice(0, 16);
    const end = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 16);
    await page.getByLabel('Campaign start').fill(start);
    await page.getByLabel('Campaign end').fill(end);
    for (const field of [button('Country: India'), page.getByLabel('Campaign end'), button('Save planning brief')]) {
      const bounds = await field.boundingBox();
      if (!bounds || bounds.x < 0 || bounds.x + bounds.width > page.viewportSize().width) throw new Error('Paid form overflows the viewport');
    }
    await page.screenshot({ path: process.env.BIZCHAT_PAID_PROMOTION_PREVIEW, fullPage: true });
    const saved = page.waitForRequest((req) => req.method() === 'PUT' && req.url().endsWith('/paid-promotion'));
    await button('Save planning brief').click();
    const brief = (await saved).postDataJSON();
    if (brief.countryCode !== 'IN' || brief.areaName !== 'Kerala' || brief.objective !== 'traffic' || brief.radiusKm !== 5
      || brief.currency !== 'USD' || brief.budgetMinor !== 2500 || brief.callToAction !== 'shop_now'
      || brief.startsAt !== `${start}:00.000Z` || brief.endsAt !== `${end}:00.000Z` || brief.adAccountId !== null) {
      throw new Error('Paid form did not submit the selected values');
    }
    await page.getByRole('heading', { name: 'Paid campaign planning brief' }).waitFor({ state: 'hidden' });
    if (browserErrors.length) throw new Error(browserErrors.join('\n'));
    console.log('Studio paid-promotion planning preview passed.');
  } else if (mockStudio) {
    const button = (name) => page.getByRole('button', { name, exact: true });
    page.setDefaultTimeout(10_000);
    if (mobileStudio) await openContent('Approved'); else await button('1 Ready to publish').click();
    await button('Open publication for preview.png').click();
    if (await button('Schedule post').count()) throw new Error('Scheduling was offered without an Instagram connection');
    if (await button('Choose paid promotion').count()) throw new Error('Paid promotion was offered without API support');
    await button('Post manually').click();
    if (process.env.BIZCHAT_MANUAL_POST_PREVIEW) await page.screenshot({ path: process.env.BIZCHAT_MANUAL_POST_PREVIEW, fullPage: true });
    await page.getByLabel('Live post URL').fill('https://example.com/studio-post');
    await button('Save published link').click();
    if (mobileStudio) {
      await page.getByText('No posts in this view.', { exact: true }).waitFor();
      await openContent('Published');
    } else {
      await page.getByText('https://example.com/studio-post', { exact: true }).waitFor();
      await button('Publication history').click();
    }
    await button('Open publication for preview.png').click();
    await page.getByText('https://example.com/studio-post', { exact: true }).waitFor();
    if (!mobileStudio) {
    const createPosts = page.waitForRequest((req) => {
      const url = new URL(req.url());
      return url.pathname === '/api/studio/posts' && url.searchParams.get('view') === 'create';
    });
    if (!(await button('Posts').count())) await button('More').click();
    await button('Posts').click();
    await createPosts;
    await page.getByText('No Studio posts yet.', { exact: true }).waitFor();
    await page.getByText('No posts in this view.', { exact: true }).waitFor();
    }
    if (process.env.BIZCHAT_CREATE_PREVIEW) await page.screenshot({ path: process.env.BIZCHAT_CREATE_PREVIEW, fullPage: true });
    if (browserErrors.length) throw new Error(browserErrors.join('\n'));
    console.log('Studio manual posting and publication history passed.');
  } else if (mockIncomingCall) {
    await page.getByText('Incoming Voice Call', { exact: true }).waitFor();
    await page.getByText('Sri Vallavan Finance', { exact: true }).waitFor();
    await page.getByText('Marcus Reeves', { exact: true }).waitFor();
    await page.screenshot({ path: '/tmp/devchat-incoming-call.png', fullPage: true });
  } else if (mockSettings) {
    const settingsNav = page.getByRole('button', { name: 'Settings' });
    await settingsNav.waitFor();
    await settingsNav.click();
    await page.getByRole('button', { name: 'Upload or change profile photo' }).waitFor();
    await page.getByRole('button', { name: 'Open appearance settings' }).waitFor();
    await page.getByRole('button', { name: 'Calendar' }).waitFor();
    await page.getByRole('button', { name: 'Calls' }).waitFor();
    await page.screenshot({ path: '/tmp/devchat-settings-menu.png', fullPage: true });
    await page.getByRole('button', { name: 'Open appearance settings' }).click();
    await page.getByRole('radio', { name: 'Use Royal Purple theme' }).click();
    await page.getByRole('button', { name: 'Back to settings' }).click();
    await page.getByRole('button', { name: 'Open ringtone settings' }).click();
    await page.getByRole('radio', { name: 'Use Soft Pulse ringtone' }).click();
    await page.screenshot({ path: '/tmp/devchat-ringtone-settings.png', fullPage: true });
  } else if (mockWorkspace) {
    await page.getByRole('button', { name: 'Calendar' }).waitFor();
    await page.getByRole('button', { name: 'Calls' }).waitFor();
    await page.getByRole('button', { name: 'Open conversation with Arun Kumar' }).waitFor();
    await page.screenshot({ path: '/tmp/devchat-workspace.png', fullPage: true });
  } else if (mockCalendar) {
    await page.getByRole('button', { name: 'Calendar' }).click();
    await page.getByRole('button', { name: 'Schedule new meeting' }).click();
    const expectedStart = new Date();
    expectedStart.setSeconds(0, 0);
    expectedStart.setMinutes(Math.floor(expectedStart.getMinutes() / 30) * 30 + 30);
    const expectedDefaultTime = `${String(expectedStart.getHours()).padStart(2, '0')}:${String(expectedStart.getMinutes()).padStart(2, '0')}`;
    const actualDefaultTime = await page.getByLabel('Meeting time').getAttribute('value');
    if (actualDefaultTime !== expectedDefaultTime) throw new Error(`Expected default meeting time ${expectedDefaultTime}, received ${actualDefaultTime}`);
    await page.getByLabel('Meeting title').fill('Product review');
    await page.getByLabel('Meeting date').fill('2026-07-14');
    await page.getByLabel('Meeting time').fill('10:30');
    await page.getByLabel('Search meeting participants').fill('Arun');
    await page.getByRole('checkbox', { name: 'Add Arun Kumar to meeting' }).click();
    await page.getByLabel('Meeting notes').fill('Review the first redesign milestone');
    await page.getByRole('button', { name: 'Save meeting' }).click();
    await page.getByText('Product review', { exact: true }).waitFor();
    await page.getByText('With Arun Kumar', { exact: true }).waitFor();
    await page.getByText('Meeting created and 1 participant notified.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Edit meeting Product review' }).click();
    await page.getByLabel('Meeting title').fill('Product review updated');
    await page.getByRole('button', { name: 'Update meeting' }).click();
    await page.getByText('Product review updated', { exact: true }).waitFor();
    await page.getByText('Meeting updated and 1 participant notified.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Chats' }).click();
    if (await page.getByText('Meeting updated and 1 participant notified.', { exact: true }).count()) throw new Error('Meeting notice is visible outside Calendar');
    await page.getByRole('button', { name: 'Calendar' }).click();
    await page.screenshot({ path: '/tmp/devchat-calendar.png', fullPage: true });
  } else if (mockCalls) {
    await page.getByRole('button', { name: 'Calls' }).click();
    await page.getByText('Recent calls', { exact: true }).waitFor();
    await page.getByText('Outgoing · Video · 12m 30s', { exact: true }).waitFor();
    await page.getByText('Incoming · Audio', { exact: true }).waitFor();
    await page.screenshot({ path: '/tmp/devchat-calls.png', fullPage: true });
  } else if (mockInbox) {
    const notificationsNav = page.getByRole('button', { name: 'Open notifications' });
    await notificationsNav.waitFor();
    await notificationsNav.click();
    await page.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
    await page.getByRole('radio', { name: 'Unread messages (1)' }).click();
    await page.getByText('Can we review the plan today?', { exact: true }).waitFor();
    if (await page.getByText('Enable alerts', { exact: true }).count()) throw new Error('Notification settings are still visible in Recent messages');
    if (await page.getByText('Test alert', { exact: true }).count()) throw new Error('Notification test control is still visible in Recent messages');
    await page.screenshot({ path: '/tmp/devchat-notifications.png', fullPage: true });
  } else if (mockPeople) {
    await page.getByRole('button', { name: 'Start new chat' }).click();
    await page.getByRole('button', { name: 'Change profile photo' }).waitFor();
    await page.getByRole('button', { name: 'Chat with Arun Kumar' }).waitFor();
    if (await page.getByText('Message', { exact: true }).count()) throw new Error('Separate Message button is still visible on the People screen');
    await page.screenshot({ path: '/tmp/devchat-people.png', fullPage: true });
  } else if (mockChat) {
    await page.getByRole('button', { name: 'Start new chat' }).click();
    await page.getByRole('button', { name: 'Chat with Arun Kumar' }).click();
    if (mockChatOffline) await page.getByText('Last seen', { exact: false }).waitFor();
    else await page.getByText('Online', { exact: true }).waitFor();
    await page.getByLabel('Message sent').waitFor();
    await page.getByLabel('Message delivered').waitFor();
    await page.getByLabel('Message read').waitFor();
    if (mockVoice) {
      const playButton = page.getByRole('button', { name: 'Play voice message' });
      await playButton.waitFor();
      await playButton.click();
      await page.getByRole('button', { name: 'Pause voice message' }).waitFor();
      await page.waitForTimeout(2400);
      await page.getByRole('button', { name: 'Play voice message' }).waitFor();
      await page.getByRole('button', { name: 'Play voice message' }).click();
      await page.getByRole('button', { name: 'Pause voice message' }).waitFor();
    }
    await page.waitForTimeout(250);
    await page.screenshot({ path: mockChatOffline ? '/tmp/bizchat-message-status-offline.png' : '/tmp/bizchat-message-status-presence.png', fullPage: true });
  } else if (mockGroup) {
    const createGroupButton = page.getByRole('button', { name: 'Create group' });
    await createGroupButton.waitFor();
    await createGroupButton.click();
    await page.getByLabel('Group name').fill('Operations');
    await page.getByLabel('Group description').fill('Daily coordination');
    await page.getByRole('checkbox', { name: 'Add Super Admin to group' }).click();
    await page.getByRole('checkbox', { name: 'Add Arun Kumar to group' }).click();
    await page.getByRole('button', { name: 'Create group with 3 members' }).click();
    await page.getByText('3 members', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Audio call Operations' }).waitFor();
    await page.getByRole('button', { name: 'Video call Operations' }).waitFor();
    await page.screenshot({ path: '/tmp/bizchat-group-chat.png', fullPage: true });
  } else if (mockLogin) {
    page.setDefaultTimeout(10_000);
    const identity = page.getByRole('textbox', { name: 'Username or mobile number' });
    await identity.fill('divya.m');
    if (await page.getByRole('button', { name: /^Country code/ }).count()) throw new Error('A username should not ask for a country code');
    await page.screenshot({ path: `/tmp/nexochat-login-${page.viewportSize().width}.png` });
    await identity.fill('+966536547919');
    if (await identity.inputValue() !== '536547919') throw new Error('The typed country code was not recognized');
    await page.getByRole('button', { name: 'Country code +966' }).click();
    await page.getByRole('button', { name: 'India +91' }).click();
    await page.getByRole('button', { name: 'Country code +91' }).click();
    await page.getByRole('button', { name: 'Saudi Arabia +966' }).click();
    await page.getByRole('textbox', { name: 'Password' }).fill('correct-password');
    await page.getByRole('checkbox', { name: 'Remember me on this device' }).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('heading', { name: 'Select your organization' }).waitFor();
    await page.screenshot({ path: `/tmp/nexochat-organizations-${page.viewportSize().width}.png` });
    await page.getByRole('button', { name: 'Open Jaab Family' }).click();
    await page.getByRole('button', { name: 'Start new chat' }).waitFor();
    const stored = await page.evaluate(() => [window.localStorage.getItem('bizchat_admin_token'), window.sessionStorage.getItem('bizchat_admin_token')]);
    if (stored[0] || stored[1] !== 'chosen-token') throw new Error('Remember me was off, but the session was kept on the device');
    await page.reload();
    await page.getByRole('button', { name: 'Start new chat' }).waitFor();
    console.log('Sign-in and organization selection passed.');
  } else if (mockCompanyAdmin) {
    page.setDefaultTimeout(10_000);
    const button = (name) => page.getByRole('button', { name, exact: true });
    await page.getByRole('heading', { name: /, Meera$/ }).waitFor();
    if (mobileStudio) {
      await button('More').click();
      await button('Administration').waitFor();
      await page.screenshot({ path: '/tmp/bizchat-mobile-more.png' });
      await button('Administration').click();
      await button('Employees').waitFor();
    } else {
      await button('Admin overview').click();
      await page.getByRole('heading', { name: 'Departments & teams' }).waitFor();
    }
    await page.screenshot({ path: `/tmp/nexochat-admin-overview-${page.viewportSize().width}.png` });
    await button(mobileStudio ? 'Employees' : '2 Active employees').click();
    await button('View or edit Divya Manoj').click();
    await button('Back to users').click();
    await page.getByText('Users', { exact: true }).last().waitFor();
    await button('Add user').click();
    await page.getByLabel('First name').waitFor();
    console.log('Organization Admin overview passed.');
  } else if (mockAdmin) {
    page.setDefaultTimeout(10_000);
    await page.getByRole('switch').first().waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Suspend Harbor Cafe' }).click();
    await page.getByRole('button', { name: 'Suspend organization' }).click();
    await page.getByRole('button', { name: 'Activate Harbor Cafe' }).click();
    await page.getByRole('button', { name: 'Suspend Harbor Cafe' }).waitFor();
    if (await page.getByRole('button', { name: 'Suspend Jaab Family' }).count()) throw new Error('The platform organization must not be listed as a customer');
    await page.screenshot({ path: `/tmp/nexochat-platform-${page.viewportSize().width}.png` });
    await page.getByRole('button', { name: 'Studio access' }).click();
    await page.getByRole('switch', { name: 'Enable Studio for Harbor Cafe' }).click();
    await page.getByLabel('1 Studio enabled').waitFor();
    await page.getByRole('button', { name: 'New organization' }).click();
    await page.getByLabel('Organization name').waitFor();
    await page.getByRole('button', { name: 'Staff accounts' }).click();
    const usersTitle = page.getByText('Users', { exact: true });
    await usersTitle.waitFor();
    const refreshButton = page.getByRole('button', { name: 'Refresh users' });
    const [titleBox, refreshBox] = await Promise.all([usersTitle.boundingBox(), refreshButton.boundingBox()]);
    if (!titleBox || titleBox.height > 50) throw new Error(`Users title wrapped incorrectly: ${JSON.stringify(titleBox)}`);
    if (!refreshBox || refreshBox.y > 340) throw new Error(`Users header is too tall: ${JSON.stringify(refreshBox)}`);
    await page.getByRole('button', { name: 'Use dark mode' }).click();
    await page.getByRole('button', { name: 'Use light mode' }).waitFor();
    await page.getByRole('button', { name: 'View or edit Divya Manoj' }).waitFor();
    await page.getByRole('button', { name: 'Assign Divya Manoj as admin' }).click();
    await page.getByRole('button', { name: 'Remove admin role from Divya Manoj' }).waitFor();
    await page.getByRole('button', { name: 'Delete user Divya Manoj' }).click();
    await page.getByRole('button', { name: 'Confirm delete user Divya Manoj' }).waitFor();
    await page.getByRole('button', { name: 'Cancel user deletion' }).click();
    await page.screenshot({ path: '/tmp/bizchat-mobile-users.png', fullPage: true });
    await page.getByRole('button', { name: 'People' }).click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Upload or change profile photo' }).waitFor();
    await page.getByRole('button', { name: 'Open user management' }).waitFor();
    await page.screenshot({ path: '/tmp/bizchat-admin-settings.png', fullPage: true });
    await page.getByRole('button', { name: 'Open user management' }).click();
    await page.getByText('Users', { exact: true }).waitFor();
  } else {
    await page.getByRole('textbox', { name: 'Username or mobile number' }).waitFor();
  }
  if (previewCompanyName) {
    await page.getByText(`Sign in to continue to ${previewCompanyName}.`, { exact: true }).waitFor();
  }
  if (!mockAuthenticated && !mockLogin) {
    if (await page.getByText('Admin sign in', { exact: true }).count()) throw new Error('Legacy Admin sign in heading is still visible');
    if (await page.getByText('Username', { exact: true }).count()) throw new Error('Username selector is still visible');
    await page.screenshot({ path: '/tmp/bizchat-mobile-login.png', fullPage: true });
  }

  if (password && !mockAuthenticated) {
    await page.getByRole('textbox', { name: 'Username or mobile number' }).fill(mobileNumber);
    await page.getByRole('textbox', { name: 'Password' }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    const companyChoice = page.getByRole('button', { name: `Open ${companyName}` });
    if (await companyChoice.isVisible()) await companyChoice.click();
    await page.getByText('Users', { exact: true }).waitFor();

    await page.getByText('Mrudul Chendran', { exact: true }).waitFor();
    await page.screenshot({ path: '/tmp/bizchat-mobile-users.png', fullPage: true });

    await page.getByRole('button', { name: 'Add user' }).click();
    await page.getByLabel('First name').waitFor();

    await page.screenshot({ path: '/tmp/bizchat-mobile-create-user.png', fullPage: true });
  }
  console.log(JSON.stringify({
    ...(!mockAuthenticated && { loginScreen: '/tmp/bizchat-mobile-login.png' }),
    ...((password || mockAdmin) && { userListScreen: '/tmp/bizchat-mobile-users.png' }),
    ...(mockAdmin && { adminSettingsScreen: '/tmp/bizchat-admin-settings.png' }),
    ...(password && !mockAdmin && { createUserScreen: '/tmp/bizchat-mobile-create-user.png' }),
    ...(mockGroup && { groupChatScreen: '/tmp/bizchat-group-chat.png' }),
    ...(mockChat && { messageStatusPresenceScreen: mockChatOffline ? '/tmp/bizchat-message-status-offline.png' : '/tmp/bizchat-message-status-presence.png' }),
    ...(mockPeople && { peopleScreen: '/tmp/devchat-people.png' }),
    ...(mockWorkspace && { workspaceScreen: '/tmp/devchat-workspace.png' }),
    ...(mockCalendar && { calendarScreen: '/tmp/devchat-calendar.png' }),
    ...(mockCalls && { callsScreen: '/tmp/devchat-calls.png' }),
    ...(mockInbox && { notificationsScreen: '/tmp/devchat-notifications.png' }),
    ...(mockSettings && { settingsMenuScreen: '/tmp/devchat-settings-menu.png', ringtoneSettingsScreen: '/tmp/devchat-ringtone-settings.png' }),
    ...(mockIncomingCall && { incomingCallScreen: '/tmp/devchat-incoming-call.png' }),
    browserErrors,
  }));
} finally {
  await browser.close();
}
