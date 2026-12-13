import { account, count, session, user, verification } from "@shuki/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { createMailer } from "./mail";
import type { Services } from "./services";

export function createAuth({ env, db }: Pick<Services, "env" | "db">) {
  const mailer = createMailer(env);
  return betterAuth({
    appName: "Shuki",
    baseURL: env.APP_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    telemetry: { enabled: false },
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      requireEmailVerification: Boolean(mailer),
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: mailer
        ? async ({ user, url }) =>
            mailer.sendLink({
              to: user.email,
              subject: "Reset your Shuki password",
              intro:
                "Someone asked to reset the password of your Shuki account. The link is valid for one hour.",
              action: "Choose a new password",
              url,
            })
        : undefined,
      // Sign-up answers the same for taken emails, so tell the real owner what happened.
      onExistingUserSignUp: mailer
        ? async ({ user }) =>
            mailer.sendLink({
              to: user.email,
              subject: "You already have a Shuki account",
              intro:
                "Someone tried to create a Shuki account with this email address, but you already have one. If this was you, sign in. Forgot your password? Use “Forgot password?” on the sign-in page.",
              action: "Sign in",
              url: new URL("/login", env.APP_URL).toString(),
            })
        : undefined,
    },
    emailVerification: mailer
      ? {
          sendOnSignUp: true,
          sendOnSignIn: true,
          autoSignInAfterVerification: true,
          sendVerificationEmail: async ({ user, url }) =>
            mailer.sendLink({
              to: user.email,
              subject: "Confirm your email for Shuki",
              intro: "Confirm your email address to finish setting up your Shuki account.",
              action: "Confirm email",
              url,
            }),
        }
      : undefined,
    user: {
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "user", input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          // The first account becomes admin. Afterwards ALLOW_REGISTRATION decides.
          before: async (newUser) => {
            const [row] = await db.select({ value: count() }).from(user);
            const isFirstUser = (row?.value ?? 0) === 0;
            if (!isFirstUser && !env.ALLOW_REGISTRATION) {
              throw new APIError("FORBIDDEN", { message: "Registration is disabled." });
            }
            return { data: { ...newUser, role: isFirstUser ? "admin" : "user" } };
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = NonNullable<Awaited<ReturnType<Auth["api"]["getSession"]>>>;
