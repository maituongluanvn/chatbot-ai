import type { Conversation } from "@chatbot-ai/shared";

export interface ConversationGroup {
  label: string;
  conversations: Conversation[];
}

const LABELS: [days: number, label: string][] = [
  [0, "dates.today"],
  [1, "dates.yesterday"],
  [7, "dates.week"],
  [30, "dates.month"],
];

/** Groups by the user's calendar days, newest first. Empty groups are left out. */
export function groupByDate(conversations: Conversation[], now = new Date()): ConversationGroup[] {
  const startOf = (daysAgo: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).getTime();

  const groups = new Map<string, Conversation[]>();
  for (const conversation of conversations.toSorted((a, b) => b.updatedAt - a.updatedAt)) {
    const label =
      LABELS.find(([days]) => conversation.updatedAt >= startOf(days))?.[1] ?? "dates.older";
    groups.set(label, [...(groups.get(label) ?? []), conversation]);
  }
  return [...groups].map(([label, items]) => ({ label, conversations: items }));
}
