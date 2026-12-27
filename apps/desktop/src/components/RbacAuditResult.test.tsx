import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildAudit } from "../../../../agents/intune-rbac-auditor/access.mjs";
import { contosoRbacEvidence, observedAt, settings } from "../../../../packages/qa-graph/fixtures/intune-rbac-contoso.mjs";
import { RbacAuditResult } from "./RbacAuditResult";

describe("RBAC audit result", () => {
  it("shows gaps and updates action-specific evidence when filters change", () => {
    const audit = buildAudit({
      ...contosoRbacEvidence(),
      coverageGaps: [{ source: "PIM eligibility", reason: "Read consent unavailable", recovery: "Add read access in Connections" }],
    }, settings, observedAt);
    render(<RbacAuditResult audit={audit} />);
    expect(screen.getByText("PIM eligibility not fully checked.")).toBeInTheDocument();
    const access = within(screen.getByRole("region", { name: "Who can wipe" }));
    expect(access.getByText("Possible scope merge")).toBeInTheDocument();
    expect(access.getAllByText("Active within window").length).toBeGreaterThan(0);
    expect(access.getAllByText("Excluded app").length).toBeGreaterThan(0);
    fireEvent.change(access.getByRole("combobox", { name: "Action" }), { target: { value: "delete" } });
    expect(access.queryByText("Possible scope merge")).not.toBeInTheDocument();
    fireEvent.change(access.getByRole("combobox", { name: "Target" }), { target: { value: "mde" } });
    expect(access.getByText(/No paths found/)).toBeInTheDocument();
    expect(screen.getAllByText("Automatable").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Manual only").length).toBeGreaterThan(0);
  });
});
