import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/src/server/db";
import { validateContactNumber } from "@/src/shared/validation";
import { cleanString, parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseJsonBody<Record<string, any>>(req);
    if (parsed.error) return parsed.error;

    const contactNumber = cleanString(parsed.data?.contactNumber);
    const verification = parsed.data?.verification ?? { method: "contact_number" };
    const phoneError = validateContactNumber(contactNumber);

    if (phoneError) {
      return NextResponse.json({ error: phoneError, tickets: [] }, { status: 400 });
    }

    if (verification?.method && verification.method !== "contact_number") {
      return NextResponse.json(
        { error: "Unsupported ticket history verification method.", tickets: [] },
        { status: 400 }
      );
    }

    const user = await dbService.getUserByContactNumber(contactNumber);
    if (!user) {
      return NextResponse.json({
        tickets: [],
        message: "No ticket history found for this contact number.",
        verification: { method: "contact_number", status: "verified" },
      });
    }

    const tickets = await dbService.getTicketsByUserId(user.id);
    return NextResponse.json({
      tickets,
      message: tickets.length ? "" : "No ticket history found for this contact number.",
      verification: { method: "contact_number", status: "verified" },
    });
  } catch (error) {
    console.error("Error fetching ticket history:", error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
