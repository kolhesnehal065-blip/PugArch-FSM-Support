import { NextRequest, NextResponse } from "next/server";
import { ISSUES } from "@/src/shared/issues";
import { fallbackClassify, generateContentWithRetry, getGeminiClient, translateText } from "@/src/server/ai";
import { parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody<{ message?: string; language?: string }>(req);
  if (parsed.error) return parsed.error;

  const { message, language } = parsed.data;

  if (!message) {
    return NextResponse.json({ error: "Message is required" }, { status: 400 });
  }

  const userLang = language || "en";

  try {
    const ai = getGeminiClient();
    const issuesPrompt = Object.values(ISSUES)
      .map((iss) => `Code: ${iss.code}, Category: ${iss.category}, Title: ${iss.title}, Solution: ${iss.solution}`)
      .join("\n");

    const systemPrompt = `You are the classification engine for PugArch FSM Support Portal. 
Your task is to analyze the user's message reporting an issue with our field force mobile application and determine if it maps to any of our 15 known issues.

Here is our problem database:
${issuesPrompt}

Analyze the user's message: "${message}"

You must respond with a JSON object containing:
- "matchedCode": The exact issue code (e.g., "A1", "B2", etc.) if there is a match with high confidence (>= 0.65). If there is no good match, return "NONE".
- "confidence": A number between 0 and 1 indicating how confident you are.
- "reasoning": A brief 1-sentence explanation of why you matched this code.

Important:
- Return ONLY the raw JSON.
- Do NOT wrap it in markdown codeblocks (e.g. do not use \`\`\`json).
- Be objective and strict with classifications.`;

    const response = await generateContentWithRetry(ai, {
      model: "gemini-2.5-flash",
      contents: systemPrompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const resultText = response.text || "{}";
    let classification = { matchedCode: "NONE", confidence: 0, reasoning: "" };
    try {
      classification = JSON.parse(resultText.trim());
    } catch {
      console.error("Failed to parse Gemini classification JSON, text was:", resultText);
    }

    if (classification.matchedCode !== "NONE" && classification.confidence >= 0.65) {
      const issue = ISSUES[classification.matchedCode];
      if (issue) {
        const translatedSolution = await translateText(issue.solution, userLang);
        const translatedTitle = await translateText(issue.title, userLang);

        return NextResponse.json({
          matchedIssueCode: issue.code,
          issueTitle: translatedTitle,
          solution: translatedSolution,
          confidence: classification.confidence,
          reasoning: classification.reasoning,
        });
      }
    }

    return NextResponse.json({
      matchedIssueCode: "NONE",
      confidence: classification.confidence,
      reasoning: classification.reasoning,
    });
  } catch (error) {
    console.warn("[GenAI] Semantic classification failed or rate-limited. Falling back to keyword engine:", error);

    const fallbackResult = fallbackClassify(message);
    if (fallbackResult.matchedCode !== "NONE") {
      const issue = ISSUES[fallbackResult.matchedCode];
      if (issue) {
        return NextResponse.json({
          matchedIssueCode: issue.code,
          issueTitle: issue.title,
          solution: issue.solution,
          confidence: fallbackResult.confidence,
          reasoning: fallbackResult.reasoning + " (Offline Keyword Engine)",
        });
      }
    }

    return NextResponse.json({
      matchedIssueCode: "NONE",
      confidence: 0,
      reasoning: "Offline Keyword Engine matched no standard FSM issues.",
    });
  }
}
