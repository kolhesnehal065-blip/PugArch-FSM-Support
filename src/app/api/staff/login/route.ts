import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/src/server/db";
import { getAdminEmails, normalizeEnvValue, parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseJsonBody<{ email?: string; password?: string }>(req);
    if (parsed.error) return parsed.error;

    const { email, password } = parsed.data;
    const adminPassword = normalizeEnvValue(process.env.ADMIN_PASSWORD);

    if (!adminPassword) {
      return NextResponse.json(
        { error: "Authentication is not configured on the server." },
        { status: 503 }
      );
    }

    const normalizedEmail = normalizeEnvValue(String(email || "")).toLowerCase();
    const normalizedPassword = normalizeEnvValue(String(password || ""));

    if (!normalizedEmail || !normalizedPassword) {
      return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
    }

    const adminEmails = getAdminEmails();
    const isAdmin = adminEmails.includes(normalizedEmail) && normalizedPassword === adminPassword;

    if (isAdmin) {
      return NextResponse.json({
        success: true,
        staff: { id: "ADM-000", name: "Supervisor Admin", email: normalizedEmail, role: "admin" },
      });
    }

    const allStaff = await dbService.getStaff();
    const member = allStaff.find((s) => s.email.toLowerCase() === normalizedEmail);

    if (!member) {
      return NextResponse.json(
        { error: "Invalid credentials. No staff account found for this email." },
        { status: 401 }
      );
    }

    if (member.status !== "active") {
      return NextResponse.json(
        { error: "Your account is inactive. Contact a supervisor." },
        { status: 403 }
      );
    }

    if (normalizedPassword !== adminPassword) {
      return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
    }

    return NextResponse.json({
      success: true,
      staff: { id: member.id, name: member.name, email: member.email, role: "technician" },
    });
  } catch (error) {
    console.error("Staff login error:", error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
