import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/src/server/db";
import { ISSUES } from "@/src/shared/issues";
import { validateContactNumber, validateEmailAddress } from "@/src/shared/validation";
import { type EmailSendResult, queueEmailDispatch, sendEmailSafe } from "@/src/server/mailer";
import {
  cleanString,
  getAppUrl,
  getEnvValue,
  isUniqueConstraintError,
  normalizeConversation,
  parseJsonBody,
} from "@/src/server/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const tickets = await dbService.getTickets();
    return NextResponse.json(tickets);
  } catch (error) {
    console.error("Error fetching tickets:", error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody<Record<string, any>>(req);
  if (parsed.error) return parsed.error;

  const {
    name,
    phone,
    email,
    designation,
    companyName,
    issueCode,
    issueTitle,
    conversation,
    language,
    sessionId,
  } = parsed.data;

  const userName = cleanString(name);
  const userPhone = cleanString(phone);
  const userEmail = cleanString(email);
  const normalizedIssueCode = cleanString(issueCode, "NONE");
  const normalizedIssueTitle = cleanString(issueTitle, "Unresolved technical issue");

  if (!userName || !userPhone || !normalizedIssueTitle) {
    return NextResponse.json(
      { error: "Full name, contact number, and issue title are required." },
      { status: 400 }
    );
  }

  const emailError = validateEmailAddress(userEmail);
  const phoneError = validateContactNumber(userPhone);
  if (emailError || phoneError) {
    return NextResponse.json({ error: emailError || phoneError }, { status: 400 });
  }

  try {
    const user = await dbService.addUser({
      name: userName,
      email: userEmail,
      phone: userPhone,
      contactNumber: userPhone,
      designation: cleanString(designation, "Field Worker"),
      companyName: cleanString(companyName, "PugArch Client"),
    });

    const ticket = await dbService.addTicket({
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      userPhone: user.phone,
      category:
        normalizedIssueCode !== "NONE"
          ? ISSUES[normalizedIssueCode]?.category || "General Support"
          : "General Escalation",
      issueCode: normalizedIssueCode,
      issueTitle: normalizedIssueTitle,
      conversation: normalizeConversation(conversation),
      status: "pending",
      assignedStaffId: null,
      assignedStaffName: null,
      resolutionNotes: null,
      language: cleanString(language, "en"),
    });

    const normalizedSessionId = cleanString(sessionId);
    if (normalizedSessionId) {
      await dbService.markChatbotInteractionsAsTicketed(normalizedSessionId, ticket.id);
    }

    const conversationHTML = ticket.conversation
      .map(
        (msg) => `
      <div style="margin-bottom: 12px; padding: 10px; border-radius: 6px; background-color: ${
        msg.sender === "user" ? "#E3F2FD" : msg.sender === "bot" ? "#F5F5F5" : "#E8F5E9"
      };">
        <strong>${msg.sender === "user" ? "End User" : msg.sender === "bot" ? "Chatbot" : "Support Staff"}:</strong>
        <p style="margin: 4px 0 0 0; font-family: sans-serif; font-size: 14px;">${cleanString(msg.message).replace(/\n/g, "<br/>")}</p>
        <span style="font-size: 11px; color: #757575;">${new Date(msg.timestamp).toLocaleString()}</span>
      </div>
    `
      )
      .join("");

    const adminEmailSubject = `🚨 [URGENT SUPPORT ALERT] New Ticket ${ticket.id} Created`;
    const adminEmailBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; border: 1px solid #E0E0E0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #D32F2F; color: white; padding: 20px; text-align: center;">
          <h2 style="margin: 0; font-size: 20px; font-weight: bold;">New Ticket Raised</h2>
          <span style="font-size: 14px;">Ticket ID: <strong>${ticket.id}</strong></span>
        </div>
        <div style="padding: 20px; background-color: #FAFAFA;">
          <h3 style="border-bottom: 2px solid #D32F2F; padding-bottom: 6px; margin-top: 0; color: #D32F2F;">User Information</h3>
          <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <tr><td style="padding: 4px 0; font-weight: bold; width: 120px;">Name:</td><td>${ticket.userName}</td></tr>
            <tr><td style="padding: 4px 0; font-weight: bold;">Contact No:</td><td>${ticket.userPhone}</td></tr>
            <tr><td style="padding: 4px 0; font-weight: bold;">Email:</td><td>${ticket.userEmail}</td></tr>
            <tr><td style="padding: 4px 0; font-weight: bold;">Designation:</td><td>${user.designation}</td></tr>
            <tr><td style="padding: 4px 0; font-weight: bold;">Company Name:</td><td>${user.companyName}</td></tr>
          </table>

          <h3 style="border-bottom: 2px solid #D32F2F; padding-bottom: 6px; margin-top: 24px; color: #D32F2F;">Issue details</h3>
          <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <tr><td style="padding: 4px 0; font-weight: bold; width: 120px;">Category:</td><td>${ticket.category}</td></tr>
            <tr><td style="padding: 4px 0; font-weight: bold;">Problem Code:</td><td><code>${ticket.issueCode}</code></td></tr>
            <tr><td style="padding: 4px 0; font-weight: bold;">Summary:</td><td><strong>${ticket.issueTitle}</strong></td></tr>
            <tr><td style="padding: 4px 0; font-weight: bold;">Timestamp:</td><td>${new Date(ticket.createdAt).toLocaleString()}</td></tr>
          </table>

          <h3 style="border-bottom: 2px solid #D32F2F; padding-bottom: 6px; margin-top: 24px; color: #D32F2F;">Complete Chat Conversation</h3>
          <div style="max-height: 400px; overflow-y: auto; background-color: white; border: 1px solid #E0E0E0; border-radius: 6px; padding: 15px;">
            ${conversationHTML || "<p style='color: #757575;'>No chat history available.</p>"}
          </div>

          <div style="margin-top: 30px; text-align: center;">
            <a href="${getAppUrl()}" style="background-color: #D32F2F; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; font-weight: bold; font-size: 14px;">Open Admin Dashboard</a>
          </div>
        </div>
      </div>
    `;
    const emailJobs: Promise<EmailSendResult>[] = [];
    const adminAlertEmail = getEnvValue("SUPPORT_ALERT_EMAIL");
    if (adminAlertEmail) {
      emailJobs.push(sendEmailSafe(adminAlertEmail, adminEmailSubject, adminEmailBody, `ticket-create:${ticket.id}:admin-alert`));
    }

    const userEmailSubject = `🎟️ [Ticket Raised] PugArch Support: Ticket ID ${ticket.id}`;
    const userEmailBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; border: 1px solid #E0E0E0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #0288D1; color: white; padding: 20px; text-align: center;">
          <h2 style="margin: 0; font-size: 20px; font-weight: bold;">PugArch FSM Support</h2>
          <span style="font-size: 14px;">We've received your query! Ticket ID: <strong>${ticket.id}</strong></span>
        </div>
        <div style="padding: 20px; background-color: #FAFAFA; font-size: 14px; line-height: 1.5; color: #37474F;">
          <p>Dear <strong>${ticket.userName}</strong>,</p>
          <p>Thank you for reaching out to PugArch FSM Mobile Support. A technical support ticket has been created regarding your issue: <strong>"${ticket.issueTitle}"</strong>.</p>
          <p>A member of our support team will review your ticket and contact you shortly.</p>
          
          <div style="background-color: #E1F5FE; border-left: 4px solid #0288D1; padding: 15px; border-radius: 0 4px 4px 0; margin: 20px 0;">
            <strong style="color: #01579B;">Ticket Summary:</strong>
            <ul style="margin: 8px 0 0 0; padding-left: 20px;">
              <li><strong>Ticket ID:</strong> ${ticket.id}</li>
              <li><strong>Category:</strong> ${ticket.category}</li>
              <li><strong>Status:</strong> ${ticket.status.toUpperCase()}</li>
              <li><strong>Created At:</strong> ${new Date(ticket.createdAt).toLocaleString()}</li>
            </ul>
          </div>
          
          <p style="font-size: 12px; color: #757575; border-top: 1px solid #E0E0E0; padding-top: 15px; margin-top: 25px;">This is an automated notification. Please do not reply directly to this email.</p>
        </div>
      </div>
    `;
    emailJobs.push(sendEmailSafe(ticket.userEmail, userEmailSubject, userEmailBody, `ticket-create:${ticket.id}:user-confirmation`));
    queueEmailDispatch(emailJobs, `ticket-create:${ticket.id}`);

    return NextResponse.json(
      {
        ...ticket,
        emailDispatch: {
          attempted: emailJobs.length,
          status: "queued",
        },
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error("Error creating ticket:", err);
    if (isUniqueConstraintError(err)) {
      return NextResponse.json({ error: "A user with this contact number already exists." }, { status: 409 });
    }
    return NextResponse.json({ error: err?.message || "Failed to generate ticket" }, { status: 500 });
  }
}
