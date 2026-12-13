import { NextResponse } from "next/server";
import { dbService } from "@/src/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await dbService.testConnection();
    const { path: _path, ...database } = dbService.getInfo();
    return NextResponse.json({ status: "ok", time: new Date().toISOString(), database });
  } catch (error) {
    console.error("Health check failed:", error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
