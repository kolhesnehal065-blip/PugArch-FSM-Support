import { NextRequest, NextResponse } from "next/server";
import { sendEmailSafe, summarizeEmailDispatch } from "@/src/server/mailer";
import { getEnvValue, normalizeEnvValue, parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody<{ to?: string }>(req);
  if (parsed.error) return parsed.error;

  const configuredRecipient = getEnvValue("SUPPORT_ALERT_EMAIL") || getEnvValue("SMTP_USER", ["SMPT_USER"]);
  const recipient = normalizeEnvValue(parsed.data?.to || configuredRecipient);
  const subject = `PugArch FSM SMTP Test - ${new Date().toISOString()}`;

  const html = `
    <div style="font-family: Arial, sans-serif; padding: 16px; border: 1px solid #E0E0E0; border-radius: 8px;">
      <h2 style="margin-top: 0;">PugArch FSM SMTP Test</h2>
      <p>This is a test email sent by the PugArch FSM support server.</p>
      <p><strong>Timestamp:</strong> ${new Date().toISOString()}</p>
      <p>If you received this, SMTP authentication and sendMail acceptance are working.</p>
    </div>
  `;

  const result = await sendEmailSafe(recipient, subject, html, "manual-test");
  if (!result.ok) {
    return NextResponse.json(
      {
        error: "SMTP test email failed",
        emailDispatch: summarizeEmailDispatch([result]),
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    success: true,
    emailDispatch: summarizeEmailDispatch([result]),
  });
}
