import { NextRequest, NextResponse } from "next/server";
import { generateContentWithRetry, getGeminiClient } from "@/src/server/ai";
import { parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody<{ audioBase64?: string; language?: string }>(req);
  if (parsed.error) return parsed.error;

  const { audioBase64, language } = parsed.data;

  if (!audioBase64) {
    return NextResponse.json({ error: "audioBase64 is required" }, { status: 400 });
  }

  const base64Data = audioBase64.replace(/^data:audio\/\w+;base64,/, "");
  const userLang = language || "en";

  try {
    const ai = getGeminiClient();

    const promptText = `Transcribe this voice message. The speaker is reporting a mobile app technical issue in English, Hindi, Marathi, or Odia.
Provide the high-accuracy transcription in the language they spoke.
Also detect the spoken language.

Return a JSON object containing:
- "transcription": The plain text transcription.
- "detectedLanguage": "en" | "hi" | "mr" | "or" based on speech.

Return ONLY the raw JSON. No markdown wrappers.`;

    const audioPart = {
      inlineData: {
        mimeType: "audio/webm",
        data: base64Data,
      },
    };

    const response = await generateContentWithRetry(ai, {
      model: "gemini-2.5-flash",
      contents: [audioPart, { text: promptText }],
      config: {
        responseMimeType: "application/json",
      },
    });

    const resultText = response.text || "{}";
    let speechResult = { transcription: "", detectedLanguage: "en" };
    try {
      speechResult = JSON.parse(resultText.trim());
    } catch {
      console.error("Failed to parse speech JSON:", resultText);
    }

    return NextResponse.json(speechResult);
  } catch (error) {
    console.warn("[GenAI] Voice transcription failed or rate-limited. Returning empty graceful fallback:", error);
    return NextResponse.json({
      transcription: "",
      error: "Speech services are temporarily busy. Please try typing your issue instead.",
      detectedLanguage: userLang,
    });
  }
}
