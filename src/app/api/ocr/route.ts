import { NextRequest, NextResponse } from "next/server";
import { ISSUES } from "@/src/shared/issues";
import { generateContentWithRetry, getGeminiClient, translateText } from "@/src/server/ai";
import { parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody<{ imageBase64?: string; language?: string }>(req);
  if (parsed.error) return parsed.error;

  const { imageBase64, language } = parsed.data;

  if (!imageBase64) {
    return NextResponse.json({ error: "imageBase64 is required" }, { status: 400 });
  }

  const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");
  const userLang = language || "en";

  try {
    const ai = getGeminiClient();

    const issuesPrompt = Object.values(ISSUES)
      .map((iss) => `Code: ${iss.code}, Title: ${iss.title}, Solution: ${iss.solution}`)
      .join("\n");

    const promptText = `Analyze this FSM app screenshot. Perform OCR (optical character recognition) on any error messages, logs, buttons, or page titles.
Then determine if the issue shown in the image matches one of our 15 preconfigured FSM issues:
${issuesPrompt}

Return a JSON object containing:
- "errorDetected": Description of what error or screen text you detected in the image.
- "matchedCode": The code of the matched issue (A1-E1) if it matches, otherwise "NONE".
- "reasoning": A brief sentence explaining why you matched this code.

Return ONLY the raw JSON. No markdown wrappers.`;

    const imagePart = {
      inlineData: {
        mimeType: "image/png",
        data: base64Data,
      },
    };

    const response = await generateContentWithRetry(ai, {
      model: "gemini-2.5-flash",
      contents: [imagePart, { text: promptText }],
      config: {
        responseMimeType: "application/json",
      },
    });

    const resultText = response.text || "{}";
    let ocrResult = { errorDetected: "", matchedCode: "NONE", reasoning: "" };
    try {
      ocrResult = JSON.parse(resultText.trim());
    } catch {
      console.error("Failed to parse OCR response JSON:", resultText);
    }

    if (ocrResult.matchedCode !== "NONE") {
      const issue = ISSUES[ocrResult.matchedCode];
      if (issue) {
        const translatedSolution = await translateText(issue.solution, userLang);
        const translatedTitle = await translateText(issue.title, userLang);

        return NextResponse.json({
          errorDetected: ocrResult.errorDetected,
          matchedIssueCode: issue.code,
          issueTitle: translatedTitle,
          solution: translatedSolution,
          reasoning: ocrResult.reasoning,
        });
      }
    }

    return NextResponse.json({
      errorDetected: ocrResult.errorDetected || "General unrecognized app issue",
      matchedIssueCode: "NONE",
      reasoning: ocrResult.reasoning || "Could not match any predefined error.",
    });
  } catch (error) {
    console.warn("[GenAI] OCR Analysis failed or rate-limited. Falling back gracefully:", error);
    return NextResponse.json({
      errorDetected: "Vision services are temporarily busy (Quota Limit).",
      matchedIssueCode: "NONE",
      reasoning: "Vision analysis is offline. Please type your error details in the chat and our assistant will help you.",
    });
  }
}
