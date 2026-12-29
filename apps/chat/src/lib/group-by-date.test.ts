import { describe, expect, it } from "vitest";
import { groupByDate } from "./group-by-date";

const at = (id: string, ...date: [number, number, number, number, number]) => ({
  id,
  title: null,
  icon: null,
  modelId: null,
  agentId: null,
  projectId: null,
  knowledgeBaseId: null,
  createdAt: 0,
  updatedAt: new Date(...date).getTime(),
});

describe("groupByDate", () => {
  it("uses calendar days, newest first, and leaves out empty groups", () => {
    const now = new Date(2026, 2, 10, 0, 30);
    const groups = groupByDate(
      [
        at("older", 2025, 11, 1, 12, 0),
        at("yesterday", 2026, 2, 9, 23, 59),
        at("month", 2026, 1, 20, 12, 0),
        at("today", 2026, 2, 10, 0, 0),
        at("now", 2026, 2, 10, 0, 29),
      ],
      now,
    );
    expect(
      groups.map(({ label, conversations }) => [label, conversations.map(({ id }) => id)]),
    ).toEqual([
      ["dates.today", ["now", "today"]],
      ["dates.yesterday", ["yesterday"]],
      ["dates.month", ["month"]],
      ["dates.older", ["older"]],
    ]);
  });
});
