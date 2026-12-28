import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const optionalString = z.preprocess((value) => value === '' ? undefined : value, z.string().min(1).optional());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().max(65535).default(5000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must contain at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  CORS_ORIGIN: z.string().default('*'),
  FCM_SERVICE_ACCOUNT_JSON: z.string().optional(),
  FCM_SERVICE_ACCOUNT_BASE64: z.string().optional(),
  WEB_PUSH_PUBLIC_KEY: optionalString,
  WEB_PUSH_PRIVATE_KEY: optionalString,
  WEB_PUSH_SUBJECT: z.string().default('https://chatto.nexovantsolutions.com'),
  LIVEKIT_URL: z.preprocess((value) => value === '' ? undefined : value, z.string().url().optional()),
  LIVEKIT_API_KEY: optionalString,
  LIVEKIT_API_SECRET: optionalString,
  STUDIO_OPENAI_API_KEY: optionalString,
  STUDIO_OPENAI_MODEL: optionalString,
  STUDIO_SARVAM_API_KEY: optionalString,
  STUDIO_META_APP_ID: optionalString,
  STUDIO_META_APP_SECRET: optionalString,
  STUDIO_INSTAGRAM_CONFIG_ID: optionalString,
  STUDIO_INSTAGRAM_REDIRECT_URL: z.string().url().default('https://chatto.nexovantsolutions.com/instagram-connect'),
  STUDIO_FFMPEG_PATH: z.string().min(1).default('ffmpeg'),
  STUDIO_FACEBOOK_CONFIG_ID: optionalString,
  STUDIO_FACEBOOK_REDIRECT_URL: z.string().url().default('https://chatto.nexovantsolutions.com/facebook-connect'),
  STUDIO_META_ADS_CONFIG_ID: optionalString,
  STUDIO_META_ADS_TEST_ACCOUNT_ID: z.preprocess((value) => value === '' ? undefined : value,
    z.string().regex(/^\d{1,40}$/).optional()),
  STUDIO_META_ADS_TEST_BUDGET_MINOR: z.preprocess((value) => value === '' ? undefined : value,
    z.coerce.number().int().min(100).max(5_000_000_000).optional()),
  STUDIO_META_ADS_REDIRECT_URL: z.string().url().default('https://chatto.nexovantsolutions.com/meta-ads-connect'),
  STUDIO_PUBLIC_API_URL: z.string().url().default('https://chatto.api.nexovantsolutions.com/bizchat/api'),
  STUDIO_SOCIAL_TOKEN_KEY: z.preprocess((value) => value === '' ? undefined : value,
    z.string().regex(/^[0-9a-f]{64}$/i, 'must be 64 hexadecimal characters').optional()),
  SOCKET_IO_PATH: z.string().min(1).default('/socket.io')
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join(', ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;
