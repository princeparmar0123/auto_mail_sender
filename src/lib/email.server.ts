import nodemailer, { type Transporter } from "nodemailer";
import type { Database } from "@/integrations/supabase/types";

export type SmtpAccountRow =
  Database["public"]["Tables"]["smtp_accounts"]["Row"];

export type EmailAttachment = {
  filename: string;
  content: Buffer;
  contentType?: string;
};

export type SendEmailInput = {
  to: string;
  subject: string;
  body: string;
  attachments?: EmailAttachment[];
};

export type SendResult =
  | { ok: true; messageId?: string }
  | {
      ok: false;
      error: string;
      kind: "bounce" | "auth" | "rate_limit" | "temporary";
    };

// One pooled connection per account, reused between sends so we don't log in for every email.
const transports = new Map<string, { key: string; transport: Transporter }>();

function getTransport(account: SmtpAccountRow) {
  const key = `${account.smtp_host}:${account.smtp_port}:${account.smtp_username}:${account.updated_at}`;
  const cached = transports.get(account.id);
  if (cached && cached.key === key) return cached.transport;
  cached?.transport.close();
  const transport = nodemailer.createTransport({
    pool: true,
    maxConnections: 1,
    host: account.smtp_host.trim(),
    port: account.smtp_port,
    secure: account.smtp_port === 465,
    requireTLS: account.smtp_port === 587,
    auth: { user: account.smtp_username.trim(), pass: account.smtp_password },
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  });
  transports.set(account.id, { key, transport });
  return transport;
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Plain-looking HTML (no images, no tracking pixels) mirroring the text version. */
export function textToHtml(text: string) {
  const linked = escapeHtml(text).replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1">$1</a>',
  );
  const paragraphs = linked
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px 0">${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222">${paragraphs}</div>`;
}

export function formatFrom(
  account: Pick<SmtpAccountRow, "sender_name" | "from_email">,
) {
  const name = account.sender_name?.trim().replace(/"/g, "");
  return name
    ? `"${name}" <${account.from_email.trim()}>`
    : account.from_email.trim();
}

function classifyError(err: unknown): SendResult {
  const e = err as { message?: string; responseCode?: number; code?: string };
  const message = e?.message ?? "Failed to send email.";
  const code = e?.responseCode ?? 0;
  const lower = message.toLowerCase();
  if (
    e?.code === "EAUTH" ||
    code === 535 ||
    code === 534 ||
    lower.includes("invalid login") ||
    lower.includes("authentication")
  ) {
    return {
      ok: false,
      error: `Login failed for this sender account: ${message}`,
      kind: "auth",
    };
  }
  if (
    code === 421 ||
    code === 450 ||
    code === 451 ||
    code === 452 ||
    lower.includes("rate") ||
    lower.includes("too many") ||
    lower.includes("limit exceeded") ||
    lower.includes("daily user sending quota")
  ) {
    return { ok: false, error: message, kind: "rate_limit" };
  }
  if (
    code >= 550 &&
    code <= 554 &&
    /(user unknown|does not exist|no such user|mailbox unavailable|recipient address rejected|invalid recipient|not found|unknown user|address rejected)/i.test(
      message,
    )
  ) {
    return { ok: false, error: message, kind: "bounce" };
  }
  if (code === 550 || code === 553)
    return { ok: false, error: message, kind: "bounce" };
  return { ok: false, error: message, kind: "temporary" };
}

export async function sendEmail(
  account: SmtpAccountRow,
  input: SendEmailInput,
): Promise<SendResult> {
  const fromEmail = account.from_email.trim();
  const replyTo = account.reply_to?.trim() || undefined;
  const unsubscribeTo = replyTo ?? fromEmail;
  try {
    const info = await getTransport(account).sendMail({
      from: formatFrom(account),
      to: input.to,
      replyTo,
      subject: input.subject,
      text: input.body,
      html: textToHtml(input.body),
      headers: {
        // Lets Gmail/Outlook show a native "Unsubscribe" link instead of the user pressing "Report spam".
        "List-Unsubscribe": `<mailto:${unsubscribeTo}?subject=unsubscribe>`,
      },
      attachments: input.attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
      })),
    });
    return { ok: true, messageId: info.messageId };
  } catch (err) {
    return classifyError(err);
  }
}

export async function verifyAccount(
  account: SmtpAccountRow,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await getTransport(account).verify();
    return { ok: true };
  } catch (err) {
    const r = classifyError(err);
    return { ok: false, error: r.ok ? "Unknown error" : r.error };
  }
}
