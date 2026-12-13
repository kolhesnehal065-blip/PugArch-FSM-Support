import { NextRequest, NextResponse } from "next/server";
import { ISSUES } from "@/src/shared/issues";
import { translateText } from "@/src/server/ai";
import { parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ subCode: string }> }
) {
  const { subCode } = await context.params;
  const parsed = await parseJsonBody<{ language?: string }>(req);
  if (parsed.error) return parsed.error;

  const userLang = parsed.data.language || "en";

  const issue = ISSUES[subCode];
  if (!issue) {
    return NextResponse.json({ error: "Issue not found" }, { status: 404 });
  }

  try {
    const translatedSolution = await translateText(issue.solution, userLang);
    const translatedTitle = await translateText(issue.title, userLang);

    return NextResponse.json({
      matchedIssueCode: issue.code,
      issueTitle: translatedTitle,
      solution: translatedSolution,
    });
  } catch (error) {
    console.error(`Error processing issue ${subCode} translation, serving fallback:`, error);
    return NextResponse.json({
      matchedIssueCode: issue.code,
      issueTitle: issue.title,
      solution: issue.solution,
    });
  }
}
