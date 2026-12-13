import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/src/server/db";
import {
  type EmailSendResult,
  logEmailDispatchSummary,
  sendEmailSafe,
  summarizeEmailDispatch,
} from "@/src/server/mailer";
import { parseJsonBody } from "@/src/server/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const parsed = await parseJsonBody<Record<string, any>>(req);
  if (parsed.error) return parsed.error;

  const { status, assignedStaffId, assignedStaffName, resolutionNotes, operatorId, operatorName } = parsed.data;

  try {
    const existingTicket = await dbService.getTicketById(id);
    if (!existingTicket) {
      return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
    }

    const updatedTicket = await dbService.updateTicket(
      id,
      {
        ...(status !== undefined ? { status } : {}),
        ...(assignedStaffId !== undefined ? { assignedStaffId } : {}),
        ...(assignedStaffName !== undefined ? { assignedStaffName } : {}),
        ...(resolutionNotes !== undefined ? { resolutionNotes } : {}),
      },
      operatorId || "ADMIN",
      operatorName || "Admin Portal"
    );

    const emailResults: EmailSendResult[] = [];

    if (status && status !== existingTicket.status) {
      const statusEmailSubject = `🔄 [Status Updated] PugArch Support: Ticket ID ${id}`;
      const statusEmailBody = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; border: 1px solid #E0E0E0; border-radius: 8px; overflow: hidden;">
          <div style="background-color: #1976D2; color: white; padding: 20px; text-align: center;">
            <h2 style="margin: 0; font-size: 20px; font-weight: bold;">Ticket Status Updated</h2>
            <span style="font-size: 14px;">Ticket ID: <strong>${id}</strong></span>
          </div>
          <div style="padding: 20px; background-color: #FAFAFA; font-size: 14px; line-height: 1.5; color: #37474F;">
            <p>Dear <strong>${updatedTicket.userName}</strong>,</p>
            <p>Your support ticket status has been updated.</p>
            
            <div style="background-color: #E3F2FD; border-left: 4px solid #1976D2; padding: 15px; border-radius: 0 4px 4px 0; margin: 20px 0;">
              <strong style="color: #0D47A1;">Current Status:</strong>
              <p style="margin: 8px 0 0 0; font-size: 14px; text-transform: capitalize;">${status}</p>
            </div>
            
            <p>If you need further assistance, please reply in the chat or open a new support request.</p>
            <p style="font-size: 11px; color: #757575; border-top: 1px solid #E0E0E0; padding-top: 15px; margin-top: 25px;">Best regards,<br/>PugArch Support Team</p>
          </div>
        </div>
      `;
      emailResults.push(
        await sendEmailSafe(updatedTicket.userEmail, statusEmailSubject, statusEmailBody, `ticket-update:${id}:status`)
      );
    }

    if (assignedStaffId) {
      const staff = (await dbService.getStaff()).find((s) => s.id === assignedStaffId);
      if (staff && staff.email) {
        const staffEmailSubject = `📥 [Assigned Ticket] Ticket ID ${id} assigned to you`;
        const staffEmailBody = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; border: 1px solid #E0E0E0; border-radius: 8px; padding: 20px; background-color: #FAFAFA;">
            <h2 style="color: #388E3C; margin-top: 0;">New Ticket Assignment</h2>
            <p>Dear <strong>${staff.name}</strong>,</p>
            <p>Ticket <strong>${id}</strong> has been assigned to you for investigation and resolution.</p>
            
            <div style="background-color: #E8F5E9; padding: 15px; border-radius: 4px; border-left: 4px solid #388E3C; margin: 15px 0;">
              <strong>Ticket details:</strong>
              <ul style="margin: 8px 0 0 0; padding-left: 20px; font-size: 14px;">
                <li><strong>User Name:</strong> ${updatedTicket.userName}</li>
                <li><strong>Contact No:</strong> ${updatedTicket.userPhone}</li>
                <li><strong>Issue Title:</strong> ${updatedTicket.issueTitle}</li>
                <li><strong>Created:</strong> ${new Date(updatedTicket.createdAt).toLocaleString()}</li>
              </ul>
            </div>
            
            <p>Please log in to your PugArch dashboard to review and resolve this ticket.</p>
          </div>
        `;
        emailResults.push(
          await sendEmailSafe(staff.email, staffEmailSubject, staffEmailBody, `ticket-update:${id}:staff-assignment`)
        );
      }
    }

    if (status === "closed") {
      const resolutionEmailSubject = `✅ [Resolved] PugArch Support: Ticket ID ${id}`;
      const resolutionEmailBody = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; border: 1px solid #E0E0E0; border-radius: 8px; overflow: hidden;">
          <div style="background-color: #388E3C; color: white; padding: 20px; text-align: center;">
            <h2 style="margin: 0; font-size: 20px; font-weight: bold;">Ticket Resolved Successfully</h2>
            <span style="font-size: 14px;">Ticket ID: <strong>${id}</strong></span>
          </div>
          <div style="padding: 20px; background-color: #FAFAFA; font-size: 14px; line-height: 1.5; color: #37474F;">
            <p>Dear <strong>${updatedTicket.userName}</strong>,</p>
            <p>We are pleased to inform you that your FSM Mobile Support ticket has been resolved and closed by our support staff.</p>
            
            <div style="background-color: #E8F5E9; border-left: 4px solid #388E3C; padding: 15px; border-radius: 0 4px 4px 0; margin: 20px 0;">
              <strong style="color: #2E7D32;">Resolution Details:</strong>
              <p style="margin: 8px 0 0 0; font-size: 14px;">${resolutionNotes || "This issue has been successfully resolved."}</p>
            </div>
            
            <p>If you are still experiencing this issue or have any other concerns, feel free to start a new chat in the app by typing 'Hi'.</p>
            <p>Thank you for your cooperation!</p>
            
            <p style="font-size: 11px; color: #757575; border-top: 1px solid #E0E0E0; padding-top: 15px; margin-top: 25px;">Best regards,<br/>PugArch Support Team</p>
          </div>
        </div>
      `;
      emailResults.push(
        await sendEmailSafe(updatedTicket.userEmail, resolutionEmailSubject, resolutionEmailBody, `ticket-update:${id}:resolution`)
      );
    }

    logEmailDispatchSummary(emailResults, `ticket-update:${id}`);
    return NextResponse.json({ ...updatedTicket, emailDispatch: summarizeEmailDispatch(emailResults) });
  } catch (err) {
    console.error("Error updating ticket:", err);
    return NextResponse.json({ error: "Failed to update ticket" }, { status: 500 });
  }
}
