import { NextResponse } from "next/server";
import { dbService } from "@/src/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const users = await dbService.getUsers();
    return NextResponse.json(users);
  } catch (error) {
    console.error("Error fetching users:", error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
