import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { createMockAppState, makeMockBridge } from "../test/test-utils";
import { AppStateProvider, useAppState } from "./AppStateContext";

it("keeps Nova availability across mutations and ignores stale desktop snapshots", async () => {
  const runtime = { novaRegisteredShortcut: "Control+Alt+Space", novaCallAssistAvailable: true };
  let snapshot = createMockAppState({ snapshotRevision: 1, ...runtime });
  window.openAdminOS = makeMockBridge({
    getAppState: async () => snapshot,
    setAutomaticNetworkRequestsEnabled: async enabled => createMockAppState({
      snapshotRevision: 3, automaticNetworkRequestsEnabled: enabled,
    }),
  });
  const { result } = renderHook(useAppState, { wrapper: AppStateProvider });
  await waitFor(() => expect(result.current.state.snapshotRevision).toBe(1));

  await act(() => result.current.setAutomaticNetworkRequestsEnabled(false));
  expect(result.current.state).toMatchObject({ ...runtime, snapshotRevision: 3, automaticNetworkRequestsEnabled: false });

  const unavailable = { novaRegisteredShortcut: null, novaCallAssistAvailable: false };
  snapshot = createMockAppState({ snapshotRevision: 2, ...unavailable });
  await act(() => result.current.refresh());
  expect(result.current.state).toMatchObject({ ...runtime, snapshotRevision: 3, automaticNetworkRequestsEnabled: false });

  snapshot = createMockAppState({ snapshotRevision: 4, ...unavailable });
  await act(() => result.current.refresh());
  expect(result.current.state).toMatchObject({ ...unavailable, snapshotRevision: 4 });
});
