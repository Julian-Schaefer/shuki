import type { ServerEnv } from "@shuki/config";
import { createTransport } from "nodemailer";

export type Mailer = {
  sendLink(message: {
    to: string;
    subject: string;
    intro: string;
    action: string;
    url: string;
  }): void;
};

type Email = { from: string; to: string; subject: string; text: string; html: string };
type Deliver = (email: Email) => Promise<unknown>;

export function createMailer(env: ServerEnv): Mailer | null {
  const deliver = env.RESEND_API_KEY
    ? resendDeliver(env.RESEND_API_KEY)
    : env.SMTP_URL
      ? smtpDeliver(env.SMTP_URL)
      : null;
  if (!deliver) return null;
  const from = env.MAIL_FROM ?? `Shuki <noreply@${new URL(env.APP_URL).hostname}>`;

  return {
    // Not awaited: response time must not reveal whether an account exists.
    sendLink({ to, subject, intro, action, url }) {
      deliver({
        from,
        to,
        subject,
        text: `${intro}\n\n${action}: ${url}\n\nIf you didn't ask for this, you can ignore this email.`,
        html: linkEmailHtml({ intro, action, url }),
      }).then(
        () => console.log(`Sent "${subject}" email`),
        (error: unknown) => console.error(`Could not send "${subject}" email:`, error),
      );
    },
  };
}

function resendDeliver(apiKey: string): Deliver {
  console.log("Email enabled via Resend API");
  return async (email) => {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(email),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(`Resend API responded ${response.status}: ${await response.text()}`);
    }
  };
}

function smtpDeliver(smtpUrl: string): Deliver {
  const transport = createTransport(smtpUrl);
  const { protocol, host } = new URL(smtpUrl);
  const server = `${protocol}//${host}`;
  console.log(`Email enabled via ${server}`);
  transport.verify().then(
    () => console.log(`SMTP server ${server} is reachable`),
    (error: unknown) => console.error(`SMTP server ${server} is not usable:`, error),
  );
  return (email) => transport.sendMail(email);
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function linkEmailHtml({ intro, action, url }: { intro: string; action: string; url: string }) {
  const href = escapeHtml(url);
  return `<!doctype html>
<html><body style="margin:0;padding:32px 16px;background:#f5f5f4;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1c1917">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#ffffff;border:1px solid #e7e5e4">
<tr><td style="padding:32px">
<p style="margin:0 0 24px;font-size:18px;font-weight:600">Shuki</p>
<p style="margin:0 0 24px;font-size:14px;line-height:1.6">${escapeHtml(intro)}</p>
<a href="${href}" style="display:inline-block;padding:12px 24px;background:#1c1917;color:#ffffff;font-size:12px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;text-decoration:none">${escapeHtml(action)}</a>
<p style="margin:24px 0 0;font-size:12px;line-height:1.6;color:#78716c">If the button doesn't work, open this link:<br><a href="${href}" style="color:#78716c;word-break:break-all">${href}</a></p>
<p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#78716c">If you didn't ask for this, you can ignore this email.</p>
</td></tr></table>
</td></tr></table>
</body></html>`;
}
