import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/src/server/db";
import { cleanString, normalizeAnalyticsCategory, parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseJsonBody<Record<string, any>>(req);
    if (parsed.error) return parsed.error;

    const {
      eventKey,
      eventType,
      category,
      issueCode,
      issueTitle,
      userId,
      sessionId,
      language,
      ticketCreated,
      ticketId,
      createdAt,
    } = parsed.data;

    const normalizedEventKey = cleanString(eventKey);
    const normalizedEventType = cleanString(eventType);
    const normalizedCategory = cleanString(category);
    const normalizedIssueTitle = cleanString(issueTitle);
    const normalizedSessionId = cleanString(sessionId);
    const normalizedLanguage = cleanString(language, "en");
    const normalizedIssueCode = issueCode === null || issueCode === undefined ? null : cleanString(issueCode);
    const analyticsCategory = normalizeAnalyticsCategory(normalizedCategory, normalizedIssueCode);
    const allowedEventTypes = new Set(["category_selected", "subcategory_selected", "solution_provided"]);

    console.log("[Analytics] Chatbot interaction received", {
      eventType: normalizedEventType,
      category: normalizedCategory,
      normalizedCategory: analyticsCategory,
      issueCode: normalizedIssueCode,
      issueTitle: normalizedIssueTitle,
      sessionId: normalizedSessionId,
    });

    if (!normalizedEventKey || !normalizedEventType || !normalizedCategory || !normalizedIssueTitle || !normalizedSessionId) {
      console.warn("[Analytics] Chatbot interaction rejected: missing required fields", {
        eventType: normalizedEventType,
        category: normalizedCategory,
        issueTitle: normalizedIssueTitle,
        sessionId: normalizedSessionId,
      });
      return NextResponse.json(
        { error: "eventKey, eventType, category, issueTitle, and sessionId are required." },
        { status: 400 }
      );
    }

    if (!allowedEventTypes.has(normalizedEventType)) {
      console.warn("[Analytics] Chatbot interaction rejected: unsupported event type", { eventType: normalizedEventType });
      return NextResponse.json({ error: "Unsupported chatbot interaction event type." }, { status: 400 });
    }

    const interaction = await dbService.recordChatbotInteraction({
      eventKey: normalizedEventKey,
      eventType: normalizedEventType as any,
      category: analyticsCategory,
      issueCode: normalizedIssueCode,
      issueTitle: normalizedIssueTitle,
      userId: userId ? cleanString(userId) : null,
      sessionId: normalizedSessionId,
      language: normalizedLanguage,
      ticketCreated: Boolean(ticketCreated),
      ticketId: ticketId ? cleanString(ticketId) : null,
      createdAt: createdAt ? cleanString(createdAt) : undefined,
    });

    if (!interaction) {
      console.log("[Analytics] Chatbot interaction deduped", { eventKey: normalizedEventKey, eventType: normalizedEventType });
      return NextResponse.json({ ok: true, deduped: true }, { status: 200 });
    }

    console.log("[Analytics] Chatbot interaction inserted", {
      id: interaction.id,
      eventType: interaction.eventType,
      category: interaction.category,
      issueCode: interaction.issueCode,
      issueTitle: interaction.issueTitle,
      ticketCreated: interaction.ticketCreated,
    });
    return NextResponse.json(interaction, { status: 201 });
  } catch (error) {
    console.error("Chatbot interaction error:", error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
