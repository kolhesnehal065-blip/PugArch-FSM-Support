import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/src/server/db";
import { validateContactNumber, validateEmailAddress } from "@/src/shared/validation";
import { parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const parsed = await parseJsonBody<Record<string, any>>(req);
  if (parsed.error) return parsed.error;

  const { name, email, phone, status } = parsed.data;
  const emailError = validateEmailAddress(email);
  const phoneError = validateContactNumber(phone);
  if (!name || emailError || phoneError) {
    return NextResponse.json(
      { error: !name ? "Technician Name is required." : emailError || phoneError },
      { status: 400 }
    );
  }
  try {
    const updated = await dbService.updateStaff(id, {
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      status,
    });
    return NextResponse.json(updated);
  } catch (err: any) {
    if (err?.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return NextResponse.json(
        { error: "A staff member with this email or phone already exists." },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: err.message }, { status: 404 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    await dbService.deleteStaff(id);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 404 });
  }
}
