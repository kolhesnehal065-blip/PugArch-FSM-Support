import { NextRequest, NextResponse } from "next/server";
import { ISSUES } from "../shared/issues";
import type { ChatMessage } from "../shared/types";

const ISSUE_CATEGORY_BY_PREFIX = Object.values(ISSUES).reduce<Record<string, string>>((acc, issue) => {
  acc[issue.code.charAt(0)] = issue.category;
  return acc;
}, {});

const KNOWN_ISSUE_CATEGORIES = new Set(Object.values(ISSUES).map((issue) => issue.category));

export function normalizeEnvValue(value: string | undefined): string {
  return (value || "").trim().replace(/^['"]|['"]$/g, "");
}

export function getEnvValue(name: string, aliases: string[] = []): string {
  const value = normalizeEnvValue(process.env[name]);
  if (value) {
    return value;
  }

  for (const alias of aliases) {
    const aliasValue = normalizeEnvValue(process.env[alias]);
    if (aliasValue) {
      console.warn(`[Config] Using ${alias} as an alias for ${name}. Rename it to ${name} in production settings when convenient.`);
      return aliasValue;
    }
  }

  return "";
}

export function getAppUrl(): string {
  const configuredUrl = getEnvValue("APP_URL");
  if (configuredUrl) {
    return configuredUrl;
  }

  const vercelUrl = getEnvValue("VERCEL_URL");
  if (vercelUrl) {
    return `https://${vercelUrl.replace(/^https?:\/\//i, "")}`;
  }

  return "http://localhost:3000";
}

export function cleanString(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function normalizeConversation(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((message): ChatMessage => {
    const sender = message?.sender === "bot" || message?.sender === "staff" ? message.sender : "user";
    return {
      sender,
      message: cleanString(message?.message, ""),
      timestamp: cleanString(message?.timestamp, new Date().toISOString()),
      ...(message?.type ? { type: message.type } : {}),
      ...(message?.mediaUrl ? { mediaUrl: message.mediaUrl } : {}),
      ...(message?.issueCode ? { issueCode: message.issueCode } : {}),
    };
  });
}

export function isUniqueConstraintError(error: any): boolean {
  return error?.code === "SQLITE_CONSTRAINT_UNIQUE" || error?.code === "23505";
}

export function getAdminEmails(): string[] {
  return normalizeEnvValue(process.env.ADMIN_EMAILS)
    .split(",")
    .map((email) => normalizeEnvValue(email).toLowerCase())
    .filter(Boolean);
}

export function normalizeAnalyticsCategory(category: string, issueCode?: string | null) {
  const trimmed = cleanString(category);
  const codePrefix = cleanString(issueCode || "").charAt(0).toUpperCase();

  if (codePrefix && ISSUE_CATEGORY_BY_PREFIX[codePrefix]) {
    return ISSUE_CATEGORY_BY_PREFIX[codePrefix];
  }

  if (KNOWN_ISSUE_CATEGORIES.has(trimmed)) {
    return trimmed;
  }

  const prefixedCategory = trimmed.match(/^([A-E])\s*(?:-|—|â€”)\s*(.+)$/i);
  if (prefixedCategory) {
    const prefix = prefixedCategory[1].toUpperCase();
    return ISSUE_CATEGORY_BY_PREFIX[prefix] || prefixedCategory[2].trim();
  }

  return trimmed;
}

export async function parseJsonBody<T = Record<string, any>>(
  req: NextRequest
): Promise<{ data: T; error?: never } | { data?: never; error: NextResponse }> {
  try {
    const text = await req.text();
    if (!text.trim()) {
      return { data: {} as T };
    }
    return { data: JSON.parse(text) as T };
  } catch {
    return {
      error: NextResponse.json({ error: "Invalid JSON in request body." }, { status: 400 }),
    };
  }
}
