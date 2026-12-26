import 'dotenv/config';
import { z } from 'zod';

/**
 * Every environment variable the API reads, validated once at boot. A missing or malformed
 * variable fails the process on startup naming the variable — not as `undefined` deep in a
 * connection string an hour into a deploy.
 */
/** `KEY=` in a `.env` file means "not set" (the example file ships that way), not an empty value. */
const blankAsUnset = <T extends z.ZodTypeAny>(inner: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), inner);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  MONGO_URI: z.string().min(1),

  /** Comma-separated allowed browser origins, for the `cors` middleware. */
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3001')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),

  /** Signs access tokens. Refresh tokens are opaque random values, so they need no secret. */
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
  /** A just-rotated refresh token may be replayed once within this many seconds. 0 disables it. */
  REFRESH_GRACE_SECONDS: z.coerce.number().int().min(0).max(60).default(10),
  /** Customers open a link and stay signed in, so their sessions are longer. */
  CUSTOMER_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(90),
  CUSTOMER_INVITE_TTL_DAYS: z.coerce.number().int().positive().default(7),
  BCRYPT_COST: z.coerce.number().int().min(8).max(15).default(12),

  /** Refresh-cookie settings (web only). `none` is for a web app on a different site; needs HTTPS. */
  COOKIE_SAMESITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  COOKIE_DOMAIN: z.string().min(1).optional(),

  /**
   * Photo/file storage (AWS S3, private bucket). Optional at boot: every other route works without
   * it, and only signing an upload fails (with a clear 503). Put the real values in `.env`, never in git.
   */
  /** Image model for AI concept designs; `OPENAI_API_KEY` is the one the assistant uses. */
  OPENAI_IMAGE_MODEL: z.string().min(1).default('gpt-image-2.6-sunburst'),
  GEMINI_API_KEY: blankAsUnset(z.string().min(1).optional()),
  GEMINI_IMAGE_MODEL: z.string().min(1).default('gemini-nano-banana-3'),
  /** Pictures the whole company may generate in any 24 hours (cost cap). */
  AI_DESIGN_DAILY_LIMIT: z.coerce.number().int().min(0).default(100),
  /** The approved picture template a saved AI design is sent with. Blank: no send button. */
  WA_AGENT_DESIGN_TEMPLATE_ID: blankAsUnset(z.string().min(1).optional()),
  S3_BUCKET: blankAsUnset(z.string().min(1).optional()),
  S3_REGION: blankAsUnset(z.string().min(1).optional()),
  AWS_ACCESS_KEY_ID: blankAsUnset(z.string().min(1).optional()),
  AWS_SECRET_ACCESS_KEY: blankAsUnset(z.string().min(1).optional()),
  /** Every object lives under this folder; use a different one per environment (e.g. Vaastu-dev). */
  STORAGE_ROOT_FOLDER: z.string().min(1).default('Vaastu'),
  /** Upload size and count limits (MB / count). */
  UPLOAD_MAX_IMAGE_MB: z.coerce.number().positive().default(10),
  UPLOAD_MAX_VIDEO_MB: z.coerce.number().positive().default(60),
  UPLOAD_MAX_RELAY_MB: z.coerce.number().positive().default(60),
  VISIT_MAX_MEDIA: z.coerce.number().int().min(1).max(50).default(20),

  /**
   * One-time codes for login, sent as a WhatsApp authentication template through WA AGENT. Optional
   * at boot: without them codes are printed to the API console instead (development only).
   */
  WA_AGENT_API_KEY: blankAsUnset(z.string().min(1).optional()),
  WA_AGENT_PHONE_NUMBER_ID: blankAsUnset(z.string().min(1).optional()),
  WHATSAPP_META_ACCESS_TOKEN: blankAsUnset(z.string().min(1).optional()),
  /** The login-code (AUTHENTICATION) template: its id from the portal, or its name (+ language). */
  WA_AGENT_OTP_TEMPLATE_ID: blankAsUnset(z.string().min(1).optional()),
  WA_AGENT_OTP_TEMPLATE: blankAsUnset(z.string().min(1).optional()),
  WA_AGENT_OTP_LANGUAGE: z.string().min(1).default('en'),
  /** The proposal-link template (`proposal_share`): body.1 name, body.2 number, body.3 company, button.0.1 token. */
  WA_AGENT_PROPOSAL_TEMPLATE_ID: blankAsUnset(z.string().min(1).optional()),
  WA_AGENT_PROPOSAL_TEMPLATE: blankAsUnset(z.string().min(1).optional()),
  WA_AGENT_PROPOSAL_LANGUAGE: z.string().min(1).default('en'),
  /**
   * The quotation-PDF template (DOCUMENT header): same slots as the link template (body.1 name,
   * body.2 number, body.3 company). Optional: without it the "attach PDF" choice is not offered.
   */
  WA_AGENT_PROPOSAL_PDF_TEMPLATE_ID: blankAsUnset(z.string().min(1).optional()),
  /** The `daily_team_report` template's id. Without it the daily report is not sent. */
  WA_AGENT_DAILY_REPORT_TEMPLATE_ID: blankAsUnset(z.string().min(1).optional()),
  WA_AGENT_BASE_URL: z.string().url().default('https://api.waagent.in/v1'),
  /** Signing secret from WA AGENT portal (API & Webhooks -> Webhooks) to verify webhook signatures. */
  WA_AGENT_WEBHOOK_SECRET: blankAsUnset(z.string().min(1).optional()),
  /** When true, restricts WhatsApp inbox routes to ADMIN accounts only (pilot gate). */
  WHATSAPP_PILOT_ADMIN_ONLY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** Emergency kill-switch: set false to pause outbound inbox replies while keeping inbound capture active. */
  WHATSAPP_OUTBOUND_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  /** Live inbox push (SSE). Set false to fall back to polling. */
  WHATSAPP_STREAM_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  /** Demo only: every code is 123456. Refused in production. */
  OTP_DEV_MODE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),

  /**
   * The business's own timezone (IANA name). A to-do "due on the 14th" is overdue when the 14th has
   * ended HERE, not in UTC. Default: India.
   */
  BUSINESS_TIMEZONE: z
    .string()
    .min(1)
    .default('Asia/Kolkata')
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'Not a valid timezone name'),

  /** Where customer invite links point (the web app). */
  WEB_BASE_URL: z.string().url().default('http://localhost:3001'),

  /**
   * Time rules, in DAYS (decimals allowed: 0.001 is about a minute, handy for demos and tests).
   * A lead not Won/Lost and unchanged this long is "stuck" and gets stagnant reminders.
   */
  LEAD_STUCK_DAYS: z.coerce.number().positive().default(2),
  /** A sent proposal never opened after this long → "unseen" reminder (once). */
  REMINDER_UNSEEN_DAYS: z.coerce.number().positive().default(2),
  /** A proposal opened this long ago with no status change since → "no action" reminder (once). */
  REMINDER_NO_ACTION_DAYS: z.coerce.number().positive().default(2),
  /** Stagnant reminders repeat every LEAD_STUCK_DAYS, at most this many times per stuck period. */
  REMINDER_STAGNANT_MAX: z.coerce.number().int().min(1).default(3),
  /** A complaint still Open/Assigned after this long → "overdue" reminder (once). */
  REMINDER_COMPLAINT_DAYS: z.coerce.number().positive().default(3),
  /** How often the reminder job runs. It is idempotent, so a shorter interval only means quicker alerts. */
  REMINDER_INTERVAL_MINUTES: z.coerce.number().positive().default(60),

  /**
   * Push (FCM). The Firebase service-account JSON, raw or base64. Optional: without it (or with
   * PUSH_ENABLED=false) nothing is pushed and in-app notifications still work. Never commit it.
   */
  FIREBASE_SERVICE_ACCOUNT_JSON: blankAsUnset(z.string().min(1).optional()),
  PUSH_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  /**
   * Push to iPhones, sent straight to Apple (APNs). iOS push is on only when the key, key id and
   * team id are all set. APNS_KEY_P8 is the .p8 file: PEM on one line with literal \n, or base64.
   * APNS_PRODUCTION=true for TestFlight / App Store builds, false for development builds (sandbox).
   */
  APNS_KEY_P8: blankAsUnset(z.string().min(1).optional()),
  APNS_KEY_ID: blankAsUnset(z.string().trim().length(10).optional()),
  APNS_TEAM_ID: blankAsUnset(z.string().trim().length(10).optional()),
  APNS_BUNDLE_ID: z.string().trim().min(1).default('in.vastukitchen.app'),
  APNS_PRODUCTION: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  /** Run scheduled jobs in this process. True on exactly one instance. */
  ENABLE_CRON: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  /**
   * Outgoing email (payslips). Optional: without SMTP_USER and SMTP_PASS nothing is sent. With
   * Gmail the password is an APP PASSWORD (needs 2-step verification), not the account password.
   */
  SMTP_HOST: z.string().min(1).default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: blankAsUnset(z.string().email().optional()),
  SMTP_PASS: blankAsUnset(z.string().min(1).optional()),

  /** Mobile app config defaults returned by `GET /api/app/config`. */
  /** Biometric machines are read through SalaryBox (https://docs.salarybox.in). Optional: HR works without. */
  SALARYBOX_API_KEY: blankAsUnset(z.string().min(1).optional()),
  /** How often punches are pulled from the biometric service (needs ENABLE_CRON). */
  BIOMETRIC_SYNC_MINUTES: z.coerce.number().positive().default(15),
  SALARYBOX_BASE_URL: z.string().url().default('https://api.salaryboxapp.com/v2/customer/v1'),

  MOBILE_MIN_VERSION: blankAsUnset(z.string().min(1).default('0.0.1')),
  MOBILE_RECOMMENDED_VERSION: blankAsUnset(z.string().min(1).default('0.1.0')),
  MOBILE_APK_URL: blankAsUnset(z.string().min(1).optional()),
  MOBILE_STORE_URL: blankAsUnset(z.string().min(1).optional()),
  MOBILE_MAINTENANCE_ACTIVE: z
    .enum(['true', 'false', '1', '0'])
    .default('false')
    .transform((value) => value === 'true' || value === '1'),
  MOBILE_MAINTENANCE_MESSAGE: z.string().default(''),
  /**
   * Logging calls on a lead by hand (web, phone, assistant). `coming_soon` until the phone app
   * records them from the call log by itself; `on` brings the manual form back.
   */
  FEATURE_CALL_LOGGING: z.enum(['on', 'coming_soon', 'off']).default('coming_soon'),

  /** AI CRM assistant (OpenAI). Optional at boot: without OPENAI_API_KEY the assistant reports configured=false. */
  OPENAI_API_KEY: blankAsUnset(z.string().min(1).optional()),
  OPENAI_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  OPENAI_CHAT_MODEL: z.string().min(1).default('gpt-6-luna'),
  OPENAI_SUMMARY_MODEL: blankAsUnset(z.string().min(1).optional()),
  OPENAI_JSON_REPAIR_MODEL: blankAsUnset(z.string().min(1).optional()),
  OPENAI_EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-small'),
  /** When true, restricts `/api/assistant/*` routes to ADMIN accounts during pilot rollout. */
  AI_PILOT_ADMIN_ONLY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** Daily prompt + completion token ceiling across the deployment. */
  AI_DAILY_TOKEN_BUDGET: z.coerce.number().int().positive().default(500_000),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`Invalid environment configuration:\n${problems}`);
  process.exit(1);
}

export const env = parsed.data;
if (env.NODE_ENV === 'production' && env.OTP_DEV_MODE) {
  console.error('OTP_DEV_MODE must not be enabled in production.');
  process.exit(1);
}
export const isProduction = env.NODE_ENV === 'production';
