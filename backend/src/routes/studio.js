import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { compareStudioTranslations, studioLanguages, studioTranslationProviders } from '../lib/studio-translation.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { addStudioPostRoutes } from './studio-posts.js';
import { addStudioAudioRoutes } from './studio-audio.js';
import { addStudioSocialAccountRoutes } from './studio-social-accounts.js';
import { addStudioPublishingConnectionRoutes } from './studio-instagram.js';
import { addStudioPostDestinationRoutes } from './studio-post-destinations.js';
import { addStudioPaidPromotionRoutes } from './studio-paid-promotions.js';
import { addStudioMetaAdsRoutes } from './studio-meta-ads.js';

const enabledSetting = "(c.settings->'studioEnabled' IS NOT DISTINCT FROM 'true'::jsonb)";
const companyParams = z.object({ companyId: z.string().uuid() });
const memberParams = z.object({ userId: z.string().uuid() });
const enabledInput = z.object({ enabled: z.boolean() });
const companyStatusInput = z.object({ status: z.enum(['active', 'suspended']) });
const rolesInput = z.object({
  role: z.enum(['editor', 'approver']),
  granted: z.boolean()
});
const translationInput = z.object({
  caption: z.string().trim().min(1).max(4000),
  targetLanguage: z.enum(Object.keys(studioLanguages)).default('en')
});

function canTranslate({ enabled, role, roles }) {
  return enabled && (role === 'company_admin' || roles.some((item) => item === 'editor' || item === 'approver'));
}

export function createStudioRouter(db) {
  const router = Router();
  router.use(authenticate(db));
  router.use(asyncHandler(async (request, _response, next) => {
    const { sub, companyId } = request.auth;
    const result = await db.query(
      `SELECT c.id, c.name, c.timezone, ${enabledSetting} AS enabled, u.role, u.studio_roles AS roles,
              ARRAY(SELECT DISTINCT r.role FROM studio_social_account_roles r
                    WHERE r.company_id = c.id AND r.user_id = u.id) AS account_roles
       FROM users u JOIN companies c ON c.id = u.company_id
       WHERE u.id = $1 AND u.company_id = $2 AND u.status = 'active' AND c.status = 'active'`,
      [sub, companyId]
    );
    if (!result.rows[0]) throw new AppError(403, 'account_inactive', 'The user or organisation is inactive');
    request.studio = result.rows[0];
    next();
  }));

  function requireRole(role) {
    return (request, _response, next) => {
      if (request.studio.role !== role) return next(new AppError(403, 'forbidden', 'You do not have permission to perform this action'));
      if (role === 'company_admin' && !request.studio.enabled) {
        return next(new AppError(403, 'studio_disabled', 'Social Media Studio is disabled for this organisation'));
      }
      next();
    };
  }

  router.get('/', (request, response) => {
    const { id, name, timezone, enabled, role, roles, account_roles: accountRoles = [] } = request.studio;
    const organizationAdmin = role === 'company_admin';
    const workspace = enabled && role !== 'super_admin';
    response.json({
      company: { id, name, timezone, enabled },
      userId: request.auth.sub,
      roles: enabled ? roles : [],
      canManageCompanies: role === 'super_admin',
      canManageMembers: enabled && role === 'company_admin',
      canAccessWorkspace: workspace && (organizationAdmin || roles.length > 0 || accountRoles.length > 0),
      canCreate: workspace && (organizationAdmin || roles.includes('editor')),
      canReview: workspace && (organizationAdmin || roles.includes('approver') || accountRoles.includes('approver')),
      canPublish: workspace && (organizationAdmin || accountRoles.includes('publisher') || accountRoles.includes('approver')),
      translationLanguages: studioLanguages,
      translationProviders: canTranslate(request.studio) ? studioTranslationProviders : null
    });
  });

  addStudioPostRoutes(router, db);
  addStudioAudioRoutes(router, db, canTranslate);
  addStudioSocialAccountRoutes(router, db, requireRole('company_admin'));
  addStudioPublishingConnectionRoutes(router, db, requireRole('company_admin'));
  addStudioPostDestinationRoutes(router, db);
  addStudioPaidPromotionRoutes(router, db);
  addStudioMetaAdsRoutes(router, db);

  router.get('/companies', requireRole('super_admin'), asyncHandler(async (_request, response) => {
    const result = await db.query(
      `SELECT c.id, c.name, c.slug, c.country, c.timezone, c.status, ${enabledSetting} AS enabled,
              EXISTS (SELECT 1 FROM users u WHERE u.company_id = c.id AND u.role = 'super_admin') AS is_platform,
              (SELECT count(*)::integer FROM departments d WHERE d.company_id = c.id AND d.status = 'active') AS department_count,
              (SELECT count(*)::integer FROM studio_posts p WHERE p.company_id = c.id) AS post_count,
              (SELECT count(*)::integer FROM users u WHERE u.company_id = c.id AND u.status = 'active') AS staff_count,
              (SELECT concat_ws(' ', u.first_name, u.last_name) FROM users u
               WHERE u.company_id = c.id AND u.role = 'company_admin' AND u.status = 'active'
               ORDER BY (u.id = c.created_by) DESC NULLS LAST, u.created_at, u.id LIMIT 1) AS admin_name
       FROM companies c ORDER BY c.name, c.slug`
    );
    response.json({ companies: result.rows });
  }));

  const translationLimit = rateLimit({
    windowMs: 60_000,
    limit: 10,
    keyGenerator: (request) => request.studio.id,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'translation_rate_limit', message: 'This organisation has reached its translation limit. Try again in a minute.' } }
  });

  router.post('/translation-preview', (request, _response, next) => {
    if (!canTranslate(request.studio)) {
      return next(new AppError(403, 'forbidden', 'Studio translation requires an enabled organisation and Studio access'));
    }
    next();
  }, validate(translationInput), translationLimit, asyncHandler(async (request, response) => {
    if (!Object.values(studioTranslationProviders).some(Boolean)) {
      throw new AppError(503, 'translation_unconfigured', 'Studio translation providers are not configured');
    }
    response.setHeader('Cache-Control', 'no-store');
    response.json({ results: await compareStudioTranslations(request.body.caption, request.body.targetLanguage) });
  }));

  router.patch('/companies/:companyId', requireRole('super_admin'), validate(companyParams, 'params'), validate(enabledInput), asyncHandler(async (request, response) => {
    const result = await db.query(
      `UPDATE companies c SET settings = settings || jsonb_build_object('studioEnabled', $2::boolean), updated_at = now()
       WHERE c.id = $1 AND c.status = 'active'
       RETURNING c.id, c.name, c.slug, ${enabledSetting} AS enabled`,
      [request.params.companyId, request.body.enabled]
    );
    if (!result.rows[0]) throw notFound('Active organisation not found');
    response.json({ company: result.rows[0] });
  }));

  // A suspended organisation is locked out by authenticate(); its data is kept.
  router.patch('/companies/:companyId/status', requireRole('super_admin'), validate(companyParams, 'params'), validate(companyStatusInput), asyncHandler(async (request, response) => {
    const { companyId } = request.params;
    const { status } = request.body;
    const result = await db.query(
      `UPDATE companies c SET status = $2, updated_at = now()
       WHERE c.id = $1 AND NOT EXISTS (SELECT 1 FROM users u WHERE u.company_id = c.id AND u.role = 'super_admin')
       RETURNING c.id, c.name, c.slug, c.status`,
      [companyId, status]
    );
    if (!result.rows[0]) throw notFound('Customer organisation not found');
    if (status === 'suspended') request.app.get('io')?.in(`company:${companyId}`).disconnectSockets(true);
    response.json({ company: result.rows[0] });
  }));

  router.get('/members', requireRole('company_admin'), asyncHandler(async (request, response) => {
    const result = await db.query(
      `SELECT id, first_name, last_name, username, mobile_number, studio_roles AS roles
       FROM users WHERE company_id = $1 AND status = 'active' AND role IN ('user', 'company_admin')
       ORDER BY first_name, last_name, id`,
      [request.studio.id]
    );
    response.json({ members: result.rows });
  }));

  router.put('/members/:userId', requireRole('company_admin'), validate(memberParams, 'params'), validate(rolesInput), asyncHandler(async (request, response) => {
    const result = await db.query(
      `WITH company AS (
         SELECT c.id FROM companies c
         WHERE c.id = $1 AND c.status = 'active' AND ${enabledSetting}
         FOR UPDATE
       )
       UPDATE users u SET studio_roles = CASE WHEN $4::boolean
         THEN array_append(array_remove(u.studio_roles, $3::text), $3::text)
         ELSE array_remove(u.studio_roles, $3::text)
       END, updated_at = now()
       FROM company WHERE u.company_id = company.id AND u.id = $2
         AND u.status = 'active' AND u.role IN ('user', 'company_admin')
       RETURNING u.id, u.first_name, u.last_name, u.username, u.mobile_number, u.studio_roles AS roles`,
      [request.studio.id, request.params.userId, request.body.role, request.body.granted]
    );
    if (!result.rows[0]) throw notFound('Active Studio member not found');
    response.json({ member: result.rows[0] });
  }));

  return router;
}
