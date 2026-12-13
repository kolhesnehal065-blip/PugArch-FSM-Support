import { NextResponse } from "next/server";
import { dbService } from "@/src/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const logs = await dbService.getAuditLogs();
    return NextResponse.json(logs);
  } catch (error) {
    console.error("Error fetching audit logs:", error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
