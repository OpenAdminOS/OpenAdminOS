import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import type { NovaRequest, NovaSpeechStatus } from "@openadminos/agent-sdk";
import { makeMockBridge, renderRoute } from "../test/test-utils";
import { LocalSpeechSetup } from "./LocalSpeechSetup";

const speechStatus = (change: Partial<NovaSpeechStatus> = {}): NovaSpeechStatus => ({
  source: "builtin", model: "tinyasr", language: "auto", autoDownloadLanguages: false, gpuAccelerated: false, available: true, ready: true, unusedBytes: 0,
  voice: { installed: false, bytes: 169_871_549, repairNeeded: false },
  turbo: { installed: false, bytes: 574_041_195, repairNeeded: false },
  packs: [
    { id: "en-es-it-pt", languages: ["en", "es", "it", "pt"], bytes: 32_201_841, bundled: true, installed: true },
    { id: "fr-de", languages: ["fr", "de"], bytes: 32_274_593, bundled: false, installed: false },
  ],
  ...change,
});

const show = (nova: (request: NovaRequest) => Promise<{ speech: NovaSpeechStatus }>, showModel = true) =>
  renderRoute(<LocalSpeechSetup showModel={showModel} />, { route: "/settings", path: "/settings", bridge: makeMockBridge({ nova }) });

it("is ready without a download and explains how answers are spoken", async () => {
  show(async () => ({ speech: speechStatus() }), false);
  expect(await screen.findByText("Speech recognition is ready")).toBeVisible();
  expect(screen.getByText(/reads answers with a system voice/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Download: Nova's voice" })).toBeEnabled();
});

it("offers an explicit language download opt-in for Chat even with a different Nova source", async () => {
  let speech = speechStatus({ source: "servers", model: "turbo" });
  const nova = vi.fn(async (request: NovaRequest) => {
    if (request.action === "speech-configure") speech = { ...speech, ...request };
    return { speech };
  });
  show(nova);
  const user = userEvent.setup();
  await user.click(await screen.findByText("Languages (1 installed)"));
  const toggle = screen.getByRole("checkbox", { name: /Download missing languages/ });
  expect(toggle).not.toBeChecked();
  expect(screen.getByText(/Hugging Face sees which pack/)).toBeVisible();
  await user.click(toggle);
  expect(nova).toHaveBeenCalledWith({ action: "speech-configure", model: "turbo", source: "servers", language: "auto", autoDownloadLanguages: true });
  expect(toggle).toBeChecked();
  await user.click(toggle);
  expect(toggle).not.toBeChecked();
});

it("downloads a language, cancels it, and offers it as a spoken language once installed", async () => {
  let status = speechStatus();
  let release: (() => void) | undefined;
  const nova = vi.fn(async (request: NovaRequest) => {
    if (request.action === "speech-install") {
      if (release) status = speechStatus({ packs: status.packs.map(pack => ({ ...pack, installed: true })) });
      else {
        status = { ...status, download: { item: request.item, receivedBytes: 5_000_000, totalBytes: 32_274_593 } };
        await new Promise<void>(resolve => { release = resolve; });
      }
    }
    if (request.action === "speech-cancel") {
      status = { ...status, download: undefined };
      release?.();
    }
    return { speech: status };
  });
  show(nova);
  const user = userEvent.setup();
  await user.click(await screen.findByText("Languages (1 installed)"));
  await user.click(screen.getByRole("button", { name: "Download: French, German" }));
  expect(nova).toHaveBeenCalledWith({ action: "speech-install", item: "fr-de" });
  expect(await screen.findByRole("progressbar")).toHaveAttribute("aria-valuenow", "5000000");
  await user.click(screen.getByRole("button", { name: "Cancel download" }));
  await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: "Download: French, German" }));
  await user.selectOptions(await screen.findByLabelText("Spoken language"), await screen.findByRole("option", { name: "German" }));
  expect(nova).toHaveBeenLastCalledWith({ action: "speech-configure", source: "builtin", model: "tinyasr", language: "de" });
});

it("offers to repair a damaged download and to remove Whisper Small", async () => {
  const nova = vi.fn(async () => ({ speech: speechStatus({
    voice: { installed: false, bytes: 169_871_549, repairNeeded: true }, unusedBytes: 190_085_487,
    failure: { item: "voice", message: "The speech download could not be completed." },
  }) }));
  show(nova);
  const user = userEvent.setup();
  expect(await screen.findByRole("alert")).toHaveTextContent("could not be completed");
  await user.click(screen.getByRole("button", { name: "Download again: Nova's voice" }));
  expect(nova).toHaveBeenCalledWith({ action: "speech-install", item: "voice" });
  await user.click(screen.getByRole("button", { name: "Remove Whisper Small" }));
  expect(nova).toHaveBeenCalledWith({ action: "speech-remove", item: "whisper-small" });
});

it("saves a silence preset and an inactivity preset for the next conversation", async () => {
  const speech = speechStatus({ preferences: { interaction: "hands-free", silenceMs: 800, idleSeconds: 120, showTimings: false } });
  const nova = vi.fn(async (request: NovaRequest) => {
    if (request.action === "speech-preferences") speech.preferences = request.preferences;
    return { speech: { ...speech } };
  });
  show(nova);
  const user = userEvent.setup();
  const silence = await screen.findByLabelText("End-of-speech wait");
  expect(silence).toHaveValue("800");
  expect(screen.getByText("Applies to the next conversation.")).toBeVisible();
  await user.selectOptions(silence, "1400");
  await user.selectOptions(screen.getByLabelText("Microphone inactivity timeout"), "300");
  expect(nova).toHaveBeenLastCalledWith({
    action: "speech-preferences",
    preferences: { interaction: "hands-free", silenceMs: 1400, idleSeconds: 300, showTimings: false },
  });
});
