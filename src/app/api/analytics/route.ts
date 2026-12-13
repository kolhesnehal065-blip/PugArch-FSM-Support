import { NextResponse } from "next/server";
import { dbService } from "@/src/server/db";
import { normalizeAnalyticsCategory } from "@/src/server/utils";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const tickets = await dbService.getTickets();
    const staff = await dbService.getStaff();
    const interactions = await dbService.getChatbotInteractions();

    const total = tickets.length;
    const pending = tickets.filter((t) => t.status === "pending").length;
    const assigned = tickets.filter((t) => t.status === "assigned").length;
    const closed = tickets.filter((t) => t.status === "closed").length;

    let closedWithResolutionTime = 0;
    let totalResolutionHours = 0;

    tickets.forEach((t) => {
      if (t.status === "closed" && t.closedAt) {
        const createdTime = new Date(t.createdAt).getTime();
        const closedTime = new Date(t.closedAt).getTime();
        const diffHrs = (closedTime - createdTime) / (1000 * 60 * 60);
        totalResolutionHours += diffHrs;
        closedWithResolutionTime++;
      }
    });

    const avgResolutionTime =
      closedWithResolutionTime > 0 ? (totalResolutionHours / closedWithResolutionTime).toFixed(1) : "0.0";

    const categoryMap: Record<string, number> = {};
    const statusMap = { pending: 0, assigned: 0, closed: 0 };
    const staffLoadMap: Record<string, number> = {};

    tickets.forEach((t) => {
      categoryMap[t.category] = (categoryMap[t.category] || 0) + 1;
      statusMap[t.status] = (statusMap[t.status] || 0) + 1;
      if (t.assignedStaffId && t.status !== "closed") {
        staffLoadMap[t.assignedStaffName || "Unknown"] = (staffLoadMap[t.assignedStaffName || "Unknown"] || 0) + 1;
      }
    });

    const chatbotCategoryMap: Record<string, number> = {};
    const chatbotSubCategoryMap: Record<string, number> = {};
    const issueSearchMap: Record<string, { name: string; count: number }> = {};
    const eventTypeCounts = {
      category_selected: 0,
      subcategory_selected: 0,
      solution_provided: 0,
    };
    const dailyChatbotMap: Record<string, number> = {};
    const dailyTicketMap: Record<string, number> = {};

    interactions.forEach((interaction) => {
      const normalizedInteractionCategory = normalizeAnalyticsCategory(interaction.category, interaction.issueCode);

      if (interaction.eventType === "category_selected") {
        eventTypeCounts.category_selected += 1;
        chatbotCategoryMap[normalizedInteractionCategory] =
          (chatbotCategoryMap[normalizedInteractionCategory] || 0) + 1;
      } else if (interaction.eventType === "subcategory_selected") {
        eventTypeCounts.subcategory_selected += 1;
        const issueKey = interaction.issueCode
          ? `${interaction.issueCode}::${interaction.issueTitle}`
          : interaction.issueTitle;
        chatbotSubCategoryMap[issueKey] = (chatbotSubCategoryMap[issueKey] || 0) + 1;
      } else if (interaction.eventType === "solution_provided") {
        eventTypeCounts.solution_provided += 1;
      }

      if (interaction.issueCode) {
        issueSearchMap[interaction.issueCode] = issueSearchMap[interaction.issueCode] || {
          name: `${interaction.issueCode} - ${interaction.issueTitle}`,
          count: 0,
        };
        issueSearchMap[interaction.issueCode].count += 1;
      } else {
        issueSearchMap[interaction.issueTitle] = issueSearchMap[interaction.issueTitle] || {
          name: interaction.issueTitle,
          count: 0,
        };
        issueSearchMap[interaction.issueTitle].count += 1;
      }

      const dayKey = new Date(interaction.createdAt).toISOString().slice(0, 10);
      dailyChatbotMap[dayKey] = (dailyChatbotMap[dayKey] || 0) + 1;
    });

    tickets.forEach((ticket) => {
      const dayKey = new Date(ticket.createdAt).toISOString().slice(0, 10);
      dailyTicketMap[dayKey] = (dailyTicketMap[dayKey] || 0) + 1;
    });

    const categoryDistribution = Object.keys(categoryMap).map((cat) => ({
      name: cat,
      value: categoryMap[cat],
    }));

    const chatbotCategoryDistribution = Object.keys(chatbotCategoryMap)
      .sort((a, b) => chatbotCategoryMap[b] - chatbotCategoryMap[a])
      .map((cat) => ({
        name: cat,
        value: chatbotCategoryMap[cat],
      }));

    const chatbotSubCategoryDistribution = Object.keys(chatbotSubCategoryMap)
      .sort((a, b) => chatbotSubCategoryMap[b] - chatbotSubCategoryMap[a])
      .map((key) => ({
        name: key,
        value: chatbotSubCategoryMap[key],
      }));

    const topSearchedIssues = Object.values(issueSearchMap)
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)
      .map((entry) => ({
        name: entry.name,
        value: entry.count,
      }));

    const dailyChatbotInteractions = Object.keys(dailyChatbotMap)
      .sort()
      .map((date) => ({
        date,
        interactions: dailyChatbotMap[date],
      }));

    const dailyTicketGeneration = Object.keys(dailyTicketMap)
      .sort()
      .map((date) => ({
        date,
        tickets: dailyTicketMap[date],
      }));

    const totalChatbotQueries = interactions.length;
    const totalCategoriesSelected = eventTypeCounts.category_selected;
    const totalSubCategoriesSelected = eventTypeCounts.subcategory_selected;
    const totalSolutionsProvided = eventTypeCounts.solution_provided;
    const totalTicketsGenerated = tickets.length;
    const ticketConversionRate =
      totalChatbotQueries > 0 ? Number(((totalTicketsGenerated / totalChatbotQueries) * 100).toFixed(1)) : 0;

    const staffLoad = staff.map((s) => ({
      name: s.name,
      tickets: staffLoadMap[s.name] || 0,
      status: s.status,
    }));

    const responseBody = {
      metrics: {
        totalTickets: total,
        pendingTickets: pending,
        activeTickets: assigned,
        closedTickets: closed,
        avgResolutionTimeHrs: parseFloat(avgResolutionTime),
        totalChatbotQueries,
        totalCategoriesSelected,
        totalSubCategoriesSelected,
        totalSolutionsProvided,
        totalTicketsGenerated,
        ticketConversionRate,
      },
      categoryDistribution,
      chatbotCategoryDistribution,
      chatbotSubCategoryDistribution,
      topSearchedIssues,
      dailyChatbotInteractions,
      dailyTicketGeneration,
      statusDistribution: [
        { name: "Pending", value: pending, color: "#EF4444" },
        { name: "Assigned", value: assigned, color: "#F59E0B" },
        { name: "Closed", value: closed, color: "#10B981" },
      ],
      staffLoad,
      sourceData: {
        interactions,
      },
    };

    console.log("[Analytics] API response", {
      tickets: tickets.length,
      interactions: interactions.length,
      categoryRows: chatbotCategoryDistribution.length,
      subCategoryRows: chatbotSubCategoryDistribution.length,
      totalCategoriesSelected,
      totalSubCategoriesSelected,
    });

    return NextResponse.json(responseBody);
  } catch (error) {
    console.error("Error computing analytics:", error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
