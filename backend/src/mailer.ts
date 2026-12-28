import nodemailer, { type TestAccount } from 'nodemailer';
import {
  BREVO_API_KEY,
  MAIL_FROM,
  MAIL_PROVIDER,
  RESEND_API_KEY,
  SMTP_HOST,
  SMTP_PASS,
  SMTP_PORT,
  SMTP_SECURE,
  SMTP_USER,
} from './config.js';

export interface RecoveryEmailPayload {
  to: string;
  displayName: string;
  resetUrl: string;
  portal: 'admin' | 'user';
  expiresInMinutes: number;
}

interface MailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailProviderAdapter {
  name: string;
  isConfigured(): boolean;
  send(msg: MailMessage): Promise<void>;
}

/** Parse `"Display Name <email@domain>"` into `{ name, email }` for HTTP API providers like Brevo */
function parseAddress(addr: string): { name?: string; email: string } {
  const m = addr.match(/^(.*)<([^>]+)>$/);
  if (m) {
    return { name: m[1].trim().replace(/^["']|["']$/g, '') || undefined, email: m[2].trim() };
  }
  return { email: addr.trim() };
}

const smtpAdapter: MailProviderAdapter = {
  name: 'smtp',
  isConfigured: () => Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS),
  async send(msg) {
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
    });
    try {
      await transporter.sendMail({
        from: msg.from,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      });
    } catch (err) {
      const msgText = err instanceof Error ? err.message : String(err);
      if (/timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH/i.test(msgText)) {
        throw new Error(
          'SMTP port blocked or timed out (Render Free blocks SMTP 465/587). Switch to MAIL_PROVIDER=brevo with BREVO_API_KEY.'
        );
      }
      throw err;
    }
  },
};

const resendAdapter: MailProviderAdapter = {
  name: 'resend',
  isConfigured: () => Boolean(RESEND_API_KEY && MAIL_FROM),
  async send(msg) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: msg.from,
        to: [msg.to],
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Resend API error (${res.status}): ${errText || res.statusText}`);
    }
  },
};

const brevoAdapter: MailProviderAdapter = {
  name: 'brevo',
  isConfigured: () => Boolean(BREVO_API_KEY && MAIL_FROM),
  async send(msg) {
    const sender = parseAddress(msg.from);
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': BREVO_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: msg.to }],
        subject: msg.subject,
        textContent: msg.text,
        htmlContent: msg.html,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Brevo API error (${res.status}): ${errText || res.statusText}`);
    }
  },
};

let etherealAccountPromise: Promise<TestAccount> | null = null;
const etherealAdapter: MailProviderAdapter = {
  name: 'ethereal',
  isConfigured: () => true,
  async send(msg) {
    if (!etherealAccountPromise) {
      etherealAccountPromise = nodemailer.createTestAccount();
    }
    const account = await etherealAccountPromise;
    const transporter = nodemailer.createTransport({
      host: account.smtp.host,
      port: account.smtp.port,
      secure: account.smtp.secure,
      auth: {
        user: account.user,
        pass: account.pass,
      },
    });
    const info = await transporter.sendMail({
      from: msg.from,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    });
    const previewUrl = nodemailer.getTestMessageUrl(info);
    // Dev-only: preview link printed ONLY in backend terminal, never exposed to browser UI
    if (previewUrl) {
      console.log(`[Ethereal Dev Email Preview] To: ${msg.to} | Open: ${previewUrl}`);
    }
  },
};

const ADAPTERS: Record<string, MailProviderAdapter> = {
  smtp: smtpAdapter,
  resend: resendAdapter,
  brevo: brevoAdapter,
  ethereal: etherealAdapter,
};

function getActiveAdapter(): MailProviderAdapter {
  return ADAPTERS[MAIL_PROVIDER] || smtpAdapter;
}

type MailSenderFn = (payload: RecoveryEmailPayload) => Promise<void>;
let customSender: MailSenderFn | null = null;

/** Test-only hook so automated tests verify email delivery without hitting external mail providers */
export function setTestMailSender(fn: MailSenderFn | null): void {
  customSender = fn;
}

export function getActiveMailProviderName(): string {
  return customSender ? 'test' : getActiveAdapter().name;
}

export function isSmtpConfigured(): boolean {
  if (customSender) return true;
  return getActiveAdapter().isConfigured();
}

export function isMailConfigured(): boolean {
  return isSmtpConfigured();
}

export async function sendMail(msg: Omit<MailMessage, 'from'> & { from?: string }): Promise<void> {
  const adapter = getActiveAdapter();
  if (!adapter.isConfigured()) {
    throw new Error(`Mail provider "${adapter.name}" is not configured.`);
  }
  await adapter.send({
    from: msg.from || MAIL_FROM,
    to: msg.to,
    subject: msg.subject,
    text: msg.text,
    html: msg.html,
  });
}

export function buildPasswordRecoveryEmail(payload: RecoveryEmailPayload): MailMessage {
  const portalLabel = payload.portal === 'admin' ? 'Admin Portal' : 'Employee Portal';
  const subject = `AdsVentures Lab — Password Recovery (${portalLabel})`;

  const text = [
    `Hello ${payload.displayName},`,
    '',
    `We received a request to reset your AdsVentures Lab ${portalLabel} password.`,
    `Click the recovery link below to set a new password (valid for ${payload.expiresInMinutes} minutes):`,
    '',
    payload.resetUrl,
    '',
    'If you did not request this, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e3e9ee;border-radius:16px;background:#ffffff;">
      <h2 style="margin:0 0 8px;color:#16232e;font-size:20px;">AdsVentures Lab</h2>
      <p style="margin:0 0 18px;color:#5e707f;font-size:13px;">${portalLabel} — Password Recovery</p>
      <p style="color:#2c3f4e;font-size:14px;line-height:1.5;">
        Hello <strong>${payload.displayName}</strong>,
      </p>
      <p style="color:#2c3f4e;font-size:14px;line-height:1.5;">
        We received a request to reset your password. Click the button below to open the Change Password page:
      </p>
      <div style="margin:24px 0;text-align:center;">
        <a href="${payload.resetUrl}" style="display:inline-block;background:#5b748c;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 26px;border-radius:10px;">
          Reset Password
        </a>
      </div>
      <p style="color:#6b7d8c;font-size:12px;line-height:1.5;">
        This recovery link expires in <strong>${payload.expiresInMinutes} minutes</strong> and can only be used once.
        If you did not request a password reset, please ignore this email.
      </p>
      <hr style="border:none;border-top:1px solid #edf1f4;margin:18px 0;" />
      <p style="color:#8ea3b5;font-size:11px;word-break:break-all;">
        If the button does not work, copy and open this link:<br/>${payload.resetUrl}
      </p>
    </div>
  `;

  return {
    from: MAIL_FROM,
    to: payload.to,
    subject,
    text,
    html,
  };
}

export async function sendPasswordRecoveryEmail(payload: RecoveryEmailPayload): Promise<void> {
  if (customSender) {
    await customSender(payload);
    return;
  }
  await sendMail(buildPasswordRecoveryEmail(payload));
}
