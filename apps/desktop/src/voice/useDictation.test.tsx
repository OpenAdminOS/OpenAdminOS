import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import IntuneChat from "../pages/IntuneChat";
import { makeMockBridge, renderRoute } from "../test/test-utils";

afterEach(() => vi.unstubAllGlobals());

function microphone(getUserMedia?: () => Promise<unknown>) {
  const port: { onmessage?: (event: { data: { frame: Float32Array }[] }) => void } = {};
  const stop = vi.fn();
  const track = { stop, onended: null };
  vi.stubGlobal("AudioContext", class {
    sampleRate = 16000; state = "running";
    audioWorklet = { addModule: async () => {} };
    createMediaStreamSource() { return { connect() {} }; }
    async close() {}
  });
  vi.stubGlobal("AudioWorkletNode", class { port = port; });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
    getUserMedia: getUserMedia ?? (async () => ({ getTracks: () => [track], getAudioTracks: () => [track] })),
  } });
  return { stop, speak: () => act(async () => port.onmessage?.({ data: [{ frame: new Float32Array(512).fill(0.5) }] })) };
}

async function openChat(dictate: (audio: Uint8Array) => Promise<{ text: string }>) {
  const bridge = makeMockBridge({ dictate: vi.fn(dictate) });
  renderRoute(<IntuneChat />, { bridge, route: "/chat", path: "/chat" });
  const box = await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
  return { bridge, box, user: userEvent.setup() };
}

it("adds dictated text to the message without sending it and closes the microphone", async () => {
  const mic = microphone();
  const { bridge, box, user } = await openChat(async () => ({ text: "Which devices are not encrypted?" }));
  await user.type(box, "Hello.");
  await user.click(screen.getByRole("button", { name: "Dictate" }));
  await screen.findByText(/^Listening/);
  await mic.speak();
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Stop dictating" }));
  await waitFor(() => expect(box).toHaveValue("Hello. Which devices are not encrypted?"));
  expect(vi.mocked(bridge.dictate).mock.calls[0]![0]).toHaveLength(44 + 1024);
  expect(mic.stop).toHaveBeenCalled();
  expect(bridge.sendIntuneChatMessage).not.toHaveBeenCalled();
});

it("finishes with Enter and discards the recording with Escape", async () => {
  const mic = microphone();
  const { bridge, box, user } = await openChat(async () => ({ text: "Show stale devices." }));
  await user.click(screen.getByRole("button", { name: "Dictate" }));
  await screen.findByText(/^Listening/);
  fireEvent.keyDown(box, { key: "Escape" });
  expect(await screen.findByRole("button", { name: "Dictate" })).toBeEnabled();
  expect(mic.stop).toHaveBeenCalled();
  expect(bridge.dictate).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Dictate" }));
  await screen.findByText(/^Listening/);
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(box).toHaveValue("Show stale devices."));
});

it("explains a denied microphone and a missing language", async () => {
  microphone(async () => { throw new DOMException("no", "NotAllowedError"); });
  const { user } = await openChat(async () => { throw new Error("Error invoking remote method 'openadminos:dictate': Error: This sounds like German. Download that language in Settings > Nova, then try again."); });
  await user.click(screen.getByRole("button", { name: "Dictate" }));
  expect(await screen.findByText(/Microphone access was denied/)).toBeVisible();
  microphone();
  await user.click(screen.getByRole("button", { name: "Dictate" }));
  await screen.findByText(/^Listening/);
  await user.click(screen.getByRole("button", { name: "Stop dictating" }));
  expect(await screen.findByText(/^This sounds like German/)).toBeVisible();
});
