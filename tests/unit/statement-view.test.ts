import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StatementView } from "@/components/finance/statement-view";
import type { StatementWithWork } from "@/lib/finance/statement";

// A contractor with no service fee terms: the statement has no target, currency or lines.
const noTerms = {
  statement: {
    period: { start: "2026-12-01", end: "2026-12-31" },
    currency: null,
    terms: [],
    target_hours: null,
    minutes: { recorded: 0, approved: 0, pending: 0, disputed: 0, breaks: 0 },
    approved_hours: "0.0000",
    additional_hours: "0.0000",
    days: [],
    exceptions: [],
    lines: [],
    total: "0.00",
    warnings: [],
  },
  workUpdates: [],
  tasks: [],
} as unknown as StatementWithWork;

describe("StatementView", () => {
  it("renders without fee terms instead of crashing", () => {
    const html = renderToString(createElement(StatementView, { data: noTerms }));
    expect(html).toContain("Not set");
    expect(html).toContain("No service fee is set up");
  });
});
