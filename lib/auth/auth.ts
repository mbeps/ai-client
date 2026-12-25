import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins/two-factor";
import { env } from "@/config/env";
import { SITE_CONFIG } from "@/config/site";
import { db } from "@/drizzle/db";
import { sendDeleteAccountVerificationEmail } from "@/lib/emails/delete-account-verification";
import { sendEmailVerificationEmail } from "@/lib/emails/email-verification";
import { sendPasswordResetEmail } from "@/lib/emails/password-reset-email";
import { sendWelcomeEmail } from "@/lib/emails/welcome-email";
import { getLogger } from "@/lib/logger";
import { collectUserExternalRefs } from "@/lib/user/collect-user-external-refs";
import { purgeUserExternalData } from "@/lib/user/purge-user-external-data";
import type { UserExternalRefsSnapshot } from "@/types/lib/user/user-external-refs";

const log = getLogger(["app", "lib", "auth"]);
// ponytail: Better Auth's beforeDelete/afterDelete share no return value, so
// snapshots are handed off in-memory per userId and cleared in `finally`
// (ceiling: a failed beforeDelete->afterDelete handoff retains 1 entry until
// process restart; upgrade to a short-lived TTL table or Redis key if needed).
const pendingUserExternalRefs = new Map<string, UserExternalRefsSnapshot>();

/**
 * Better Auth server instance for all authentication operations. **SERVER-ONLY** — never import in client components.
 * Configured with email/password, GitHub and Discord OAuth, passkey, and two-factor authentication plugins.
 * Sessions are JWT-based encrypted HTTP-only cookies (7-day expiration, refreshed daily) via the nextCookies plugin.
 * Requires BETTER_AUTH_SECRET for HMAC signing and BETTER_AUTH_URL for callback routing.
 * Transactional emails (verification, password reset, account deletion, welcome) dispatch via Postmark.
 *
 * @see {@link https://better-auth.com/docs} for configuration options
 * @see {@link lib/auth/auth-client.ts} for client-side usage
 * @author Maruf Bepary
 */
export const auth = betterAuth({
  appName: SITE_CONFIG.NAME,
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  user: {
    deleteUser: {
      enabled: true,
      sendDeleteAccountVerification: async ({ user, url }) => {
        await sendDeleteAccountVerificationEmail({ user, url });
      },
      beforeDelete: async (user) => {
        try {
          const snapshot = await collectUserExternalRefs(user.id);
          pendingUserExternalRefs.set(user.id, snapshot);
        } catch (err) {
          pendingUserExternalRefs.delete(user.id);
          throw err;
        }
      },
      afterDelete: async (user) => {
        const snapshot = pendingUserExternalRefs.get(user.id);
        try {
          if (snapshot) {
            await purgeUserExternalData(snapshot);
          }
        } finally {
          pendingUserExternalRefs.delete(user.id);
        }
      },
    },
    additionalFields: {
      // Intentionally left empty for future extensibility
    },
  },
  emailAndPassword: {
    enabled: env.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => {
      await sendPasswordResetEmail({ user, url });
    },
  },
  emailVerification: {
    autoSignInAfterVerification: true,
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmailVerificationEmail({ user, url });
    },
  },
  socialProviders: {
    ...(env.CLIENT_ID_GITHUB && env.CLIENT_SECRET_GITHUB
      ? {
          github: {
            clientId: env.CLIENT_ID_GITHUB,
            clientSecret: env.CLIENT_SECRET_GITHUB,
          },
        }
      : {}),
    ...(env.CLIENT_ID_DISCORD && env.CLIENT_SECRET_DISCORD
      ? {
          discord: {
            clientId: env.CLIENT_ID_DISCORD,
            clientSecret: env.CLIENT_SECRET_DISCORD,
          },
        }
      : {}),
    ...(env.CLIENT_ID_GOOGLE && env.CLIENT_SECRET_GOOGLE
      ? {
          google: {
            clientId: env.CLIENT_ID_GOOGLE,
            clientSecret: env.CLIENT_SECRET_GOOGLE,
          },
        }
      : {}),
  },
  session: {
    // JWT-based stateless sessions with encrypted cookies
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // Refresh session token every 24 hours
    cookieCache: {
      enabled: true,
      maxAge: 60 * 60 * 24 * 7, // 7 days cache duration
      strategy: "jwt", // JWT tokens for session validation
    },
  },
  plugins: [twoFactor(), passkey(), nextCookies()],
  database: drizzleAdapter(db, {
    provider: "pg",
  }),
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path.startsWith("/sign-up")) {
        const user = ctx.context.newSession?.user ?? {
          name: ctx.body.name,
          email: ctx.body.email,
        };

        if (user != null) {
          // Non-critical: a mail outage must not fail sign-up.
          ctx.context.runInBackground(
            sendWelcomeEmail(user).catch((error: unknown) => {
              log.error("Welcome email failed: {error}", { error });
            }),
          );
        }
      }
    }),
  },
});
