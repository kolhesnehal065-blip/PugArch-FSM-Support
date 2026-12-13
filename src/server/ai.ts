import { GoogleGenAI } from "@google/genai";

let aiClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY || "MY_GEMINI_API_KEY";
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      console.warn("Warning: GEMINI_API_KEY is not configured or is a placeholder. AI operations might fail.");
    }
    aiClient = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

export async function generateContentWithRetry(
  ai: GoogleGenAI,
  params: {
    model: string;
    contents: any;
    config?: any;
  },
  maxRetries = 3,
  initialDelayMs = 1000
): Promise<any> {
  let attempt = 0;
  let delay = initialDelayMs;
  let lastError: any = null;

  const modelsToTry = [
    params.model || "gemini-2.5-flash",
    "gemini-1.5-flash",
    "gemini-2.5-pro",
    "gemini-1.5-pro",
    "gemini-3.5-flash",
  ];

  for (let i = 0; i < modelsToTry.length; i++) {
    const modelToUse = modelsToTry[i];
    const isLastModel = i === modelsToTry.length - 1;
    attempt = 0;
    delay = initialDelayMs;

    while (attempt < maxRetries) {
      try {
        console.log(`[GenAI] Calling model ${modelToUse} (Attempt ${attempt + 1}/${maxRetries})...`);
        const response = await ai.models.generateContent({
          ...params,
          model: modelToUse,
        });
        return response;
      } catch (error: any) {
        lastError = error;
        attempt++;
        const errorMessage = error?.message || (typeof error === "string" ? error : JSON.stringify(error));

        const isQuotaExceeded =
          errorMessage.includes("429") ||
          errorMessage.includes("ResourceExhausted") ||
          errorMessage.includes("quota") ||
          errorMessage.includes("Quota");

        const isTransient =
          errorMessage.includes("503") ||
          errorMessage.includes("UNAVAILABLE") ||
          errorMessage.includes("high demand") ||
          errorMessage.includes("temporary");

        if (isLastModel && attempt === maxRetries) {
          console.error(`[GenAI] Error with ${modelToUse} on attempt ${attempt} (LAST FALLBACK EXHAUSTED):`, errorMessage);
        } else {
          console.log(`[GenAI] Handled info/warning with ${modelToUse} on attempt ${attempt} (will fallback/retry):`, errorMessage);
        }

        if (isQuotaExceeded) {
          console.log(`[GenAI] Quota/Rate limit exceeded for ${modelToUse}. Switching to next model immediately...`);
          break;
        } else if (isTransient && attempt < maxRetries) {
          console.log(`[GenAI] Transient error detected. Retrying in ${delay}ms...`);
          await new Promise((resolve) => setTimeout(resolve, delay));
          delay *= 2;
        } else {
          break;
        }
      }
    }
  }

  throw lastError;
}

export async function translateText(text: string, targetLanguage: string): Promise<string> {
  if (!targetLanguage || targetLanguage === "en" || targetLanguage === "english") {
    return text;
  }
  const langMap: Record<string, string> = {
    hi: "Hindi",
    mr: "Marathi",
    or: "Odia",
  };
  const targetLangName = langMap[targetLanguage] || targetLanguage;
  try {
    const ai = getGeminiClient();
    const response = await generateContentWithRetry(ai, {
      model: "gemini-2.5-flash",
      contents: `Translate the following FSM support system instructions or solution text into fluent, grammatically correct, and natural ${targetLangName}. 
Preserve all formatting, markdown bold markers (**), numbered bullet points, and spacing exactly.
Do not append any explanations, greetings, or notes. Return only the translated text.

Text:
${text}`,
    });
    return response.text?.trim() || text;
  } catch (error) {
    console.error(`Translation error to ${targetLangName}, falling back to English:`, error);
    return text;
  }
}

export function fallbackClassify(message: string): { matchedCode: string; confidence: number; reasoning: string } {
  const text = message.toLowerCase();

  if (
    (text.includes("user") || text.includes("account") || text.includes("signup") || text.includes("sign up") || text.includes("register")) &&
    (text.includes("not found") || text.includes("created") || text.includes("exist") || text.includes("error") || text.includes("fail"))
  ) {
    return { matchedCode: "A1", confidence: 0.85, reasoning: "Matched keywords relating to signup and unregistered accounts." };
  }

  if (
    text.includes("login") ||
    text.includes("log in") ||
    text.includes("sign in") ||
    text.includes("signin") ||
    text.includes("credential") ||
    text.includes("password")
  ) {
    return { matchedCode: "A2", confidence: 0.85, reasoning: "Matched keywords relating to login and credential issues." };
  }

  if (
    text.includes("out of geofence") ||
    (text.includes("geofence") && (text.includes("accuracy") || text.includes("outside") || text.includes("accuracy limit")))
  ) {
    return { matchedCode: "B1", confidence: 0.85, reasoning: "Matched keywords relating to geofence boundaries and GPS accuracy." };
  }

  if (
    text.includes("site") &&
    (text.includes("not visible") || text.includes("pending") || text.includes("assignment") || text.includes("assign") || text.includes("not showing"))
  ) {
    return { matchedCode: "B2", confidence: 0.85, reasoning: "Matched keywords relating to pending site or geofence assignment." };
  }

  if (
    (text.includes("geofence") && (text.includes("missing") || text.includes("not found") || text.includes("not on map"))) ||
    text.includes("kml") ||
    text.includes("boundary")
  ) {
    return { matchedCode: "B3", confidence: 0.85, reasoning: "Matched keywords relating to missing geofences or KML boundary files." };
  }

  if (
    text.includes("location") &&
    (text.includes("not fetching") || text.includes("permission") || text.includes("gps") || text.includes("disabled") || text.includes("turn on"))
  ) {
    return { matchedCode: "B4", confidence: 0.85, reasoning: "Matched keywords relating to disabled GPS or denied location permissions." };
  }

  if (
    text.includes("face") ||
    text.includes("selfie") ||
    text.includes("facial") ||
    text.includes("camera") ||
    text.includes("recogni")
  ) {
    return { matchedCode: "C1", confidence: 0.85, reasoning: "Matched keywords relating to face recognition, selfie upload, or camera permissions." };
  }

  if (
    text.includes("attendance") &&
    (text.includes("sync") || text.includes("upload") || text.includes("offline") || text.includes("not updating"))
  ) {
    return { matchedCode: "C2", confidence: 0.85, reasoning: "Matched keywords relating to attendance records and offline synchronization." };
  }

  if (
    text.includes("tracking") &&
    (text.includes("live") || text.includes("update") || text.includes("not updating") || text.includes("map status"))
  ) {
    return { matchedCode: "C3", confidence: 0.8, reasoning: "Matched keywords relating to real-time tracking updates." };
  }

  if (
    text.includes("route") ||
    (text.includes("tracking") && (text.includes("wrong") || text.includes("incorrect") || text.includes("misplaced")))
  ) {
    return { matchedCode: "C4", confidence: 0.85, reasoning: "Matched keywords relating to wrong routing or incorrect travel tracks." };
  }

  if (
    text.includes("patrol") ||
    text.includes("patrolling") ||
    text.includes("checkpoint") ||
    text.includes("guard status")
  ) {
    return { matchedCode: "C5", confidence: 0.85, reasoning: "Matched keywords relating to patrolling activities and status reporting." };
  }

  if (
    text.includes("crash") ||
    text.includes("crashing") ||
    text.includes("close") ||
    text.includes("stopping") ||
    text.includes("force close")
  ) {
    return { matchedCode: "D1", confidence: 0.85, reasoning: "Matched keywords relating to app crashes or unstable device behavior." };
  }

  if (
    text.includes("slow") ||
    text.includes("lag") ||
    text.includes("sluggish") ||
    text.includes("performance") ||
    text.includes("ram") ||
    text.includes("freeze")
  ) {
    return { matchedCode: "D2", confidence: 0.85, reasoning: "Matched keywords relating to application lag and system slowdown." };
  }

  if (
    text.includes("install") ||
    text.includes("download") ||
    text.includes("storage") ||
    text.includes("play store") ||
    text.includes("package")
  ) {
    return { matchedCode: "D3", confidence: 0.85, reasoning: "Matched keywords relating to app installation or Google Play download issues." };
  }

  if (
    text.includes("loss") ||
    text.includes("lost") ||
    text.includes("logout") ||
    text.includes("log out") ||
    text.includes("deleted")
  ) {
    return { matchedCode: "E1", confidence: 0.85, reasoning: "Matched keywords relating to unsynced data loss upon logging out." };
  }

  return { matchedCode: "NONE", confidence: 0, reasoning: "No reliable keyword mapping found." };
}
