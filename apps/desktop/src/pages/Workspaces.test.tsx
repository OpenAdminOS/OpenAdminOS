import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import {
  ConversationWorkspaceProvider,
  useConversations,
} from "../state/conversations";
import { makeMockBridge, renderWithAppState } from "../test/test-utils";
import Workspaces from "./Workspaces";

describe("embedded Workspaces", () => {
  it("omits unverified chats from the link picker without relying on title text", async () => {
    const now = new Date().toISOString();
    const workspace = {
      id: "review", tenantId: "tenant", title: "Review", status: "active" as const,
      evidenceCount: 0, conversationCount: 0, runCount: 0, noteCount: 0,
      createdAt: now, updatedAt: now, notes: [], links: [], evidence: [],
    };
    const chat = { title: "Organization unverified", createdAt: now, updatedAt: now };
    const bridge = makeMockBridge({
      listIntuneChatConversations: async () => [
        { ...chat, id: "blocked", unverifiedOwner: true }, { ...chat, id: "docs" },
      ],
      listWorkspaces: async () => [workspace],
      getWorkspace: async () => workspace,
    });
    renderWithAppState(<Workspaces embedded selectedWorkspaceId={workspace.id} />, { bridge });
    expect(await screen.findByRole("option", { name: chat.title })).toHaveValue("docs");
  });

  it("consumes a shell create request once", async () => {
    const user = userEvent.setup();
    renderWithAppState(
      <ConversationWorkspaceProvider>
        <WorkspaceCreateHarness />
      </ConversationWorkspaceProvider>,
      { route: "/chat?panel=workspaces", bridge: makeMockBridge() },
    );

    await user.click(screen.getByRole("button", { name: "Request create workspace" }));
    expect(screen.getByRole("dialog", { name: "Create workspace" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Hide workspaces" }));
    await user.click(screen.getByRole("button", { name: "Show workspaces" }));
    expect(screen.queryByRole("dialog", { name: "Create workspace" })).not.toBeInTheDocument();
  });
});

function WorkspaceCreateHarness() {
  const [visible, setVisible] = useState(true);
  const {
    workspaceCreateRequest,
    requestWorkspaceCreate,
    consumeWorkspaceCreateRequest,
  } = useConversations();
  return (
    <>
      <button type="button" onClick={requestWorkspaceCreate}>
        Request create workspace
      </button>
      <button type="button" onClick={() => setVisible((current) => !current)}>
        {visible ? "Hide workspaces" : "Show workspaces"}
      </button>
      {visible ? (
        <Workspaces
          embedded
          createRequest={workspaceCreateRequest}
          onCreateRequestConsumed={consumeWorkspaceCreateRequest}
        />
      ) : null}
    </>
  );
}
