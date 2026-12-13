import nodemailer from "nodemailer";
import { getEnvValue } from "./utils";

let mailTransporter: nodemailer.Transporter | null = null;
let mailTransporterVerified = false;

export type EmailSendResult = {
  ok: boolean;
  attemptId: string;
  to: string;
  subject: string;
  stage: "validation" | "configuration" | "connection" | "sendMail";
  messageId?: string;
  response?: string;
  accepted?: string[];
  rejected?: string[];
  envelope?: unknown;
  error?: unknown;
};

export function isValidEmailAddress(email: string | undefined | null): boolean {
  if (!email) return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.toLowerCase() === "n/a") return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

function getSmtpConfig() {
  const host = getEnvValue("SMTP_HOST", ["SMPT_HOST"]) || "smtp.gmail.com";
  const port = Number.parseInt(getEnvValue("SMTP_PORT", ["SMPT_PORT"]) || "587", 10);
  const user = getEnvValue("SMTP_USER", ["SMPT_USER"]);
  const pass = getEnvValue("SMTP_PASS", ["SMPT_PASS"]).replace(/\s+/g, "");

  return {
    host,
    port: Number.isFinite(port) ? port : 587,
    user,
    pass,
    secure: Number.isFinite(port) ? port === 465 : false,
  };
}

function logSmtpConfig(config: ReturnType<typeof getSmtpConfig>) {
  console.log(
    `[SMTP] host=${config.host} port=${config.port} secure=${config.secure} user=${config.user || "(missing)"} pass=${config.pass ? "(configured)" : "(missing)"}`
  );
}

function formatSmtpError(error: any) {
  return {
    name: error?.name,
    message: error?.message || String(error),
    code: error?.code,
    command: error?.command,
    response: error?.response,
    responseCode: error?.responseCode,
    rejected: error?.rejected,
    rejectedErrors: error?.rejectedErrors?.map((rejectedError: any) => ({
      recipient: rejectedError?.recipient,
      response: rejectedError?.response,
      responseCode: rejectedError?.responseCode,
      command: rejectedError?.command,
      code: rejectedError?.code,
      message: rejectedError?.message,
    })),
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
    }),
  ]);
}

function shouldVerifySmtpConnection(): boolean {
  const configured = getEnvValue("SMTP_VERIFY");
  if (configured) {
    return configured.toLowerCase() === "true";
  }

  return !process.env.VERCEL;
}

async function getMailTransporter(attemptId = "SMTP"): Promise<nodemailer.Transporter> {
  if (!mailTransporter) {
    const config = getSmtpConfig();
    logSmtpConfig(config);

    if (config.user && config.pass) {
      try {
        console.log(`[SMTP:${attemptId}] Initializing transporter.`);
        mailTransporter = nodemailer.createTransport({
          host: config.host,
          port: config.port,
          secure: config.secure,
          auth: { user: config.user, pass: config.pass },
          connectionTimeout: 5000,
          greetingTimeout: 5000,
          socketTimeout: 8000,
          tls: {
            rejectUnauthorized: false,
          },
        });
        mailTransporter.on("error", (error) => {
          console.error(`[SMTP:${attemptId}] Transporter runtime error:`, formatSmtpError(error));
        });
      } catch (err) {
        console.error(`[SMTP:${attemptId}] Failed to initialize transporter:`, formatSmtpError(err));
        throw err;
      }
    } else {
      const error = new Error("Missing SMTP_USER or SMTP_PASS in environment.");
      console.error(`[SMTP:${attemptId}] ${error.message}`);
      throw error;
    }
  }

  if (mailTransporter && !mailTransporterVerified && shouldVerifySmtpConnection()) {
    try {
      console.log(`[SMTP:${attemptId}] Verifying SMTP connection/authentication.`);
      await withTimeout(mailTransporter.verify(), 5000, "SMTP verify");
      mailTransporterVerified = true;
      console.log(`[SMTP:${attemptId}] Transporter verified successfully.`);
    } catch (error) {
      mailTransporter = null;
      mailTransporterVerified = false;
      console.error(`[SMTP:${attemptId}] Transporter verification failed:`, formatSmtpError(error));
      throw error;
    }
  }

  if (mailTransporter && !shouldVerifySmtpConnection()) {
    mailTransporterVerified = true;
  }

  return mailTransporter;
}

export function logEmailDispatchSummary(results: EmailSendResult[], context: string) {
  const failed = results.filter((result) => !result.ok);
  const succeeded = results.filter((result) => result.ok);
  console.log(
    `[SMTP:${context}] Dispatch summary: ${succeeded.length} succeeded, ${failed.length} failed.`
  );
  if (failed.length > 0) {
    console.error(
      `[SMTP:${context}] Failed email attempts:`,
      failed.map((result) => ({
        attemptId: result.attemptId,
        to: result.to,
        subject: result.subject,
        stage: result.stage,
        error: result.error,
      }))
    );
  }
}

export function summarizeEmailDispatch(results: EmailSendResult[]) {
  return {
    attempted: results.length,
    succeeded: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
    results: results.map((result) => ({
      ok: result.ok,
      attemptId: result.attemptId,
      to: result.to,
      subject: result.subject,
      stage: result.stage,
      messageId: result.messageId,
      response: result.response,
      accepted: result.accepted,
      rejected: result.rejected,
      error: result.error,
    })),
  };
}

export function queueEmailDispatch(emailJobs: Promise<EmailSendResult>[], context: string) {
  if (emailJobs.length === 0) {
    return;
  }

  Promise.all(emailJobs)
    .then((results) => logEmailDispatchSummary(results, context))
    .catch((error) => {
      console.error(`[SMTP:${context}] Unexpected background email dispatch failure:`, formatSmtpError(error));
    });
}

export async function sendEmailSafe(
  to: string,
  subject: string,
  htmlContent: string,
  context = "general"
): Promise<EmailSendResult> {
  const attemptId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  console.log(`[SMTP:${attemptId}] Send attempt started. context=${context} to=${to} subject="${subject}"`);

  if (!isValidEmailAddress(to)) {
    const result: EmailSendResult = {
      ok: false,
      attemptId,
      to,
      subject,
      stage: "validation",
      error: "Invalid recipient email address.",
    };
    console.error(`[SMTP:${attemptId}] Invalid recipient email address.`, result);
    return result;
  }

  try {
    const transporter = await getMailTransporter(attemptId);
    const sender = getEnvValue("SMTP_FROM", ["MAIL_FROM"]) || getEnvValue("SMTP_USER", ["SMPT_USER"]);
    if (!sender) {
      throw new Error("SMTP_USER is not configured.");
    }
    console.log(`[SMTP:${attemptId}] sendMail started. from=${sender} to=${to}`);
    const result = await withTimeout(
      transporter.sendMail({
        from: `"PugArch FSM Support" <${sender}>`,
        to,
        subject,
        html: htmlContent,
      }),
      8000,
      `SMTP send to ${to}`
    );

    const sendResult: EmailSendResult = {
      ok: Array.isArray(result.accepted) ? result.accepted.length > 0 : true,
      attemptId,
      to,
      subject,
      stage: "sendMail",
      messageId: result.messageId,
      response: result.response,
      accepted: result.accepted,
      rejected: result.rejected,
      envelope: result.envelope,
    };

    console.log(`[SMTP:${attemptId}] sendMail completed.`, sendResult);
    if (!sendResult.ok || (sendResult.rejected && sendResult.rejected.length > 0)) {
      console.error(`[SMTP:${attemptId}] SMTP server rejected one or more recipients.`, sendResult);
    }

    return sendResult;
  } catch (error) {
    const formattedError = formatSmtpError(error);
    const result: EmailSendResult = {
      ok: false,
      attemptId,
      to,
      subject,
      stage: mailTransporterVerified ? "sendMail" : "connection",
      error: formattedError,
    };
    console.error(`[SMTP:${attemptId}] Email send failed.`, result);
    return result;
  }
}
