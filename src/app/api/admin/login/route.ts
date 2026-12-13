import { NextRequest, NextResponse } from "next/server";
import { getAdminEmails, normalizeEnvValue, parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody<{ email?: string; password?: string }>(req);
  if (parsed.error) return parsed.error;

  const { email, password } = parsed.data;
  const adminEmails = getAdminEmails();
  const adminPassword = normalizeEnvValue(process.env.ADMIN_PASSWORD);

  if (!adminEmails.length || !adminPassword) {
    return NextResponse.json(
      { error: "Admin authentication is not configured on the server." },
      { status: 503 }
    );
  }

  const normalizedEmail = normalizeEnvValue(String(email || "")).toLowerCase();
  const normalizedPassword = normalizeEnvValue(String(password || ""));
  if (adminEmails.includes(normalizedEmail) && normalizedPassword === adminPassword) {
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: "Invalid administrative credentials." }, { status: 401 });
}
