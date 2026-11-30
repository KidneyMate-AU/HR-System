import { describe, expect, it } from "vitest";
import { terms } from "@/lib/terms";

describe("terms", () => {
  it("words contractors as service providers", () => {
    expect(terms("contractor").offer).toBe("Service agreement");
    expect(terms("contractor").timesheet).toBe("Service-hours statement");
    expect(terms("contractor").payslip).toBe("Payment confirmation");
    expect(terms("contractor").people).toBe("Contractors");
  });
  it("words employees conventionally", () => {
    expect(terms("employee")).toMatchObject({ person: "Employee", offer: "Offer letter", compensation: "Salary" });
  });
});
