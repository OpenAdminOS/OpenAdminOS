import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { DeviceHealthResult } from "../shared/openAdminOS";
import { makeMockBridge } from "../test/test-utils";
import { DeviceHealthReport, isDeviceHealthResult } from "./DeviceHealthReport";

const asOf = "2026-12-10T12:00:00Z";
const lastSyncDateTime = "2026-10-01T10:00:00Z";

function syncReport(stale: number, unknown = 0): DeviceHealthResult {
  return {
    kind: "intune-device-health", sample: false, asOf, tools: ["stale-sync"], total: stale + unknown,
    staleSync: {
      days: 30, stale, unknown,
      devices: Array.from({ length: stale }, (_, index) => ({
        id: `id-${index + 1}`,
        deviceName: index === 0 ? "" : `Device ${index + 1}`,
        lastSyncDateTime,
      })),
    },
    interpretation: "Review sync times in Intune.",
  };
}

describe("Device health report", () => {
  it("only recognises saved reports with valid device rows and consistent totals", () => {
    const result = syncReport(1, 2);
    result.tools.push("compliance");
    result.compliance = { compliant: 3 };
    expect(isDeviceHealthResult(result)).toBe(true);
    const sync = result.staleSync!;
    const device = sync.devices[0]!;
    for (const row of [null, { ...device, id: null }, { ...device, deviceName: {} }, { ...device, lastSyncDateTime: "unknown" }]) {
      expect(isDeviceHealthResult({ ...result, staleSync: { ...sync, devices: [row] } })).toBe(false);
    }
    expect(isDeviceHealthResult({ ...result, staleSync: { ...sync, devices: [] } })).toBe(false);
    expect(isDeviceHealthResult({ ...result, staleSync: { ...sync, unknown: 3 } })).toBe(false);
    expect(isDeviceHealthResult({ ...result, compliance: { compliant: 2 } })).toBe(false);
    expect(isDeviceHealthResult({ ...result, compliance: { unexpected: 3 } })).toBe(false);
    expect(isDeviceHealthResult({ ...result, asOf: "invalid" })).toBe(false);
  });

  it("labels the sample and separates compliance counts from the suggested next check", () => {
    const result: DeviceHealthResult = {
      kind: "intune-device-health", sample: true, asOf, tools: ["compliance"], total: 6,
      compliance: { inGracePeriod: 1, compliant: 3, noncompliant: 2 },
      interpretation: "Check the grace period separately.",
    };
    const question = "What is the compliance breakdown?";
    render(<DeviceHealthReport question={question} result={result} />);

    const report = within(screen.getByRole("region", { name: "Sample device health" }));
    expect(report.getByText(question)).toBeVisible();
    expect(report.getByText(new Date(asOf).toLocaleString())).toBeVisible();
    expect(report.getByText("Sample devices").parentElement).toHaveTextContent("6");
    expect(report.queryByText("Managed devices")).toBeNull();
    expect(report.getAllByRole("term").map(term => term.textContent)).toEqual(["Compliant", "Noncompliant", "In grace period"]);
    expect(report.getAllByRole("definition").map(item => item.textContent)).toEqual(["3", "2", "1"]);
    expect(report.queryByRole("table")).toBeNull();
    expect(report.queryByText("Unknown sync time")).toBeNull();
    expect(report.getByRole("heading", { name: "Suggested next check" }).parentElement).toHaveTextContent(result.interpretation);
  });

  it("pages only the stale Intune devices, with unknown times separate and an ID for an unnamed device", async () => {
    const user = userEvent.setup();
    render(<DeviceHealthReport result={syncReport(51, 2)} question="Which devices stopped syncing?" />);
    const report = within(screen.getByRole("region", { name: "Intune device health" }));
    expect(report.getByText("Managed devices").parentElement).toHaveTextContent("53");
    expect(report.getByText("No sync for 30 days").parentElement).toHaveTextContent("51");
    expect(report.getByText("Unknown sync time").parentElement).toHaveTextContent("2");
    expect(report.queryByText("Compliance breakdown")).toBeNull();
    const previous = report.getByRole("button", { name: "Previous" });
    const next = report.getByRole("button", { name: "Next" });
    const rows = () => within(report.getByRole("table")).getAllByRole("row").slice(1);

    expect(previous).toBeDisabled();
    expect(report.getByText("1–25 of 51")).toBeVisible();
    expect(rows()).toHaveLength(25);
    expect(rows()[0]).toHaveTextContent("id-1");
    expect(rows()[0]).toHaveTextContent(new Date(lastSyncDateTime).toLocaleString());
    await user.click(next);
    expect(report.getByText("26–50 of 51")).toBeVisible();
    expect(rows()[0]).toHaveTextContent("Device 26");
    expect(rows().at(-1)).toHaveTextContent("Device 50");
    await user.click(next);
    expect(report.getByText("51–51 of 51")).toBeVisible();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveTextContent("Device 51");
    expect(next).toBeDisabled();
    await user.click(previous);
    expect(report.getByText("26–50 of 51")).toBeVisible();
    expect(next).toBeEnabled();
  });

  it("shows, copies and hides the entire raw result independently of the visible page", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge();
    window.openAdminOS = bridge;
    const result = syncReport(26);
    const { container } = render(<DeviceHealthReport result={result} question="A private question" />);
    const show = screen.getByRole("button", { name: "Show raw" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Device 26")).toBeNull();
    expect(container.querySelector("pre")).toBeNull();
    await user.click(show);
    const hide = screen.getByRole("button", { name: "Hide raw" });
    expect(hide).toHaveAttribute("aria-expanded", "true");
    const json = JSON.stringify(result, null, 2);
    expect(container.querySelector("pre")?.textContent).toEqual(json);
    await user.click(screen.getByRole("button", { name: "Copy JSON" }));
    expect(bridge.writeClipboardText).toHaveBeenCalledExactlyOnceWith(json);
    await user.click(hide);
    expect(container.querySelector("pre")).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy JSON" })).toBeNull();
  });

  it("shows an empty inventory without empty charts, tables or pagination", () => {
    const result = syncReport(0);
    result.tools.push("compliance");
    result.compliance = {};
    render(<DeviceHealthReport result={result} question={undefined} />);
    expect(screen.getByText("No devices were returned for this check.")).toBeVisible();
    expect(screen.queryByText("Compliance breakdown")).toBeNull();
    expect(screen.queryByText("Devices past the sync threshold")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("distinguishes no matches from no inventory and keeps unknown sync times visible", () => {
    const result = syncReport(0, 2);
    result.total = 6;
    result.staleSync!.days = 1;
    render(<DeviceHealthReport result={result} question={undefined} />);
    expect(screen.getByText("No sync for 1 day").parentElement).toHaveTextContent("0");
    expect(screen.getByText("Unknown sync time").parentElement).toHaveTextContent("2");
    expect(screen.getByText("No known sync times matched this threshold.")).toBeVisible();
    expect(screen.queryByText("No devices were returned for this check.")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();
  });
});
