import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/src/server/db";
import { validateContactNumber, validateEmailAddress } from "@/src/shared/validation";
import { parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const staff = await dbService.getStaff();
    return NextResponse.json(staff);
  } catch (error) {
    console.error("Error fetching staff:", error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody<Record<string, any>>(req);
  if (parsed.error) return parsed.error;

  const { name, email, phone, status } = parsed.data;
  if (!name || !email || !phone) {
    return NextResponse.json({ error: "Name, email, and phone are required" }, { status: 400 });
  }
  const emailError = validateEmailAddress(email);
  const phoneError = validateContactNumber(phone);
  if (emailError || phoneError) {
    return NextResponse.json({ error: emailError || phoneError }, { status: 400 });
  }
  try {
    const newStaff = await dbService.addStaff({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      status: status || "active",
    });
    return NextResponse.json(newStaff, { status: 201 });
  } catch (err: any) {
    const message =
      err?.code === "SQLITE_CONSTRAINT_UNIQUE"
        ? "A staff member with this email or phone already exists."
        : err?.message || "Failed to add staff member.";
    return NextResponse.json(
      { error: message },
      { status: err?.code === "SQLITE_CONSTRAINT_UNIQUE" ? 409 : 500 }
    );
  }
}
