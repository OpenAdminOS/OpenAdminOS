# What OpenAdminOS can borrow from Hermes Agent

Reviewed 2026-12-31 against [Nous Research’s Hermes Agent at 355036f](https://github.com/NousResearch/hermes-agent/tree/355036fdea317c716661a395dab01ac814693005) and [OpenAdminOS at 5a168b3](https://github.com/OpenAdminOS/OpenAdminOS/tree/5a168b3138f990d70997fd7cd97b734f3b8933ae). This records the original findings before implementation. The [desktop specification](../SPEC.md) now describes the adopted behavior.

**Start with two reproducible failures.** A report can be sent again to a different recipient after a restart. Chat can act on a tool request from a reply the model server marked incomplete. Both fixes fit existing TypeScript code. For a new admin workflow, the strongest idea is to turn a successful investigation into a reviewed, reusable read-only check.

## 1. Keep interrupted deliveries from going to the wrong recipient

**Reproduced.** I used the desktop [delivery fixture](../../apps/desktop/electron/run-delivery.test.ts#L100-L185) with a synthetic report and a fake WhatsApp Web client. The client recorded acceptance locally. I ended the Node process before it returned the message ID, reopened the same profile in another process and processed the queue when due.

| Case | Sends recorded by the fake client |
| --- | --- |
| Normal completion, then reopen | Once to self |
| Interrupted, same rule | Twice to self |
| Interrupted, change the agent’s rule before retry | Once to self, then once to the new group |

The [queue claim](../../apps/desktop/electron/run-delivery.ts#L412-L456) updates an attempt counter and the next retry date. The [queue item](../../apps/desktop/electron/run-delivery-format.ts#L39-L48) has no destination binding. The [WhatsApp sender](../../apps/desktop/electron/run-delivery.ts#L783-L882) reads the current rule on each attempt. In both interrupted cases the old step still said `running` beside a completed retry. The other connectors share the queue. Their remote delivery semantics need separate checks.

Hermes’s [cron delivery queue](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/cron/delivery_queue.py#L302-L347) distinguishes a pending send from one whose sender disappeared. It records the latter as unknown and [tests that recovery sends nothing](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/tests/cron/test_delivery_queue.py#L200-L215).

**Apply it here.** Save the delivery intent with the [terminal run](../../apps/desktop/electron/runs.ts#L2716-L2729). Bind it to the original organization, connector account, effective destination and rule revision. Keep raw recipient identifiers out of logs. Recheck that binding before every attempt and stop if it changes. Persist that a send is starting before calling the connector. If acceptance is uncertain, close the pending step with **Delivery unconfirmed. Check the original destination before resending.** Keep bounded retries for known transient failures before acceptance.

**Pass condition.** Repeating the three cases produces one send each. The two interrupted cases show the uncertainty in Runs. A deliberate resend requires review of the target and never reruns the agent. A separate failure before dispatch can still retry against the unchanged rule.

## 2. Check how a model reply ended before using it

**Reproduced.** A loopback HTTP fixture exercised both LM Studio and Lemonade through the real [Chat loop](../../apps/desktop/electron/intune-chat/agentic-loop.ts#L489-L538). The first response contained valid JSON requesting `query_cache` for one managed device. A temporary SQLite store held a synthetic device. The fixture checked that its name appeared in the next model request.

Both adapters ran the read and completed the turn for a normal `stop` and for all five defective responses below.

- A stream ended cleanly after the text, without a finish reason or `[DONE]`.
- A malformed data frame followed the text, then `[DONE]`.
- The server reported `length` or `content_filter` before `[DONE]` in two separate streams.
- A non-streaming response reported `length`.

The shared adapter [returns nonempty JSON content](../../packages/runtime/src/llm-openai-compatible.ts#L294-L308) and [skips malformed frames and reports completion at end of stream](../../packages/runtime/src/llm-openai-compatible.ts#L374-L429). A parser can accept the JSON even when the provider did not finish normally.

**Apply it here.** Use the [Hermes local inference evaluation](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/evals/local_inference_compare/harness.py#L367-L426) as a test specification. Its stream reader distinguishes a valid ending, a cutoff and a usage trailer. Check both response paths in the shared adapter before accepting a final answer or dispatching a tool. Preserve supported `[DONE]`-only streams, valid stop frames, usage and user cancellation. Offer a specific recovery for each failure without switching providers or resending automatically.

**Pass condition.** All five defective cases per adapter produce zero tool calls. The control reads the cache once. Verify the supported endings against actual server versions before release.

## 3. Turn a good investigation into a repeatable check

Hermes’s [learn prompt](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/agent/learn_prompt.py#L148-L192) asks what can be reused and checks existing skills first. OpenAdminOS already has a [Save as skill proposal](../mockups/35-personal-agent.html#L1261-L1296), installed-agent routing and a [manifest builder](../../apps/desktop/electron/state.ts#L7780-L7851) that can also draft writes.

**Example.** After a stale-device investigation, an admin wants to repeat the same check excluding kiosks. Offer a matching installed agent first. Otherwise preview the supported read steps, the inactivity threshold, the kiosk filter, the organization and the permissions required. If the builder cannot express the filter, say so and stop. A broader check would answer a different question.

Generate the draft from approved step types and reviewed parameters. Exclude transcripts, device IDs, result rows, incident notes, prior approvals and one-use evidence. Enforce the read-only restriction in the main process on generation and save. Keep review, installation, execution and scheduling separate. For a repeated installed check, borrow Hermes’s [dismissible suggestions](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/cron/suggestions.py#L117-L145) to open the existing [schedule review](../../apps/desktop/src/pages/AgentDetail.tsx#L655-L668). A local match on run metadata needs no background model request.

**Pass condition.** Saving the example makes no service call, sends no report and creates no schedule. A later run requires the active organization and current grants. Dismissing a schedule suggestion keeps it dismissed for that configuration.

## Other patterns worth testing

| Pattern | OpenAdminOS application | Check before adopting |
| --- | --- | --- |
| [Message-level search](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/tools/session_search_tool.py#L655-L684) | [SQLite search](../../apps/desktop/electron/intune-chat/sqlite-store.ts#L503-L523) already matches message text. Return a dated, redacted excerpt and a message ID so the [command palette](../../apps/desktop/src/components/CommandPalette.tsx#L142-L150) can open the exact turn. | Search for the same device name in two organizations. Show only verified hits in the active one. Recheck on open. Keep search local and out of model history. |
| [Compact tool lists](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/tools/tool_search_catalog.py#L426-L491) | [Chat](../../apps/desktop/electron/intune-chat/tools.ts#L626-L649) selects an MCP tool by name with empty parameters. Keep its name, host and fenced purpose there. Give the validated schema to the [separate query writer](../../apps/desktop/electron/intune-chat/mcp-query-writer.ts#L67-L86). | Compare tool selection and arguments on the same questions. Preserve host disclosure, required sources, schema checks and privacy filters with no extra model call. |
| [Separate viewing from use](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/tools/skill_usage.py#L552-L571) | [Settings](../../apps/desktop/src/pages/Settings.tsx#L1435-L1459) groups approved instructions by agent. Show each instruction, its origin and when it was last included in a dispatched prompt. Allow individual withdrawal. | Withdraw one of two instructions and verify only the other reaches the next [prompt](../../apps/desktop/electron/intune-chat/service.ts#L854-L867). Keep decisions local. Previews do not count as use. |
| [Peer request deduplication](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/plugins/platforms/a2a/adapter.py#L637-L685) | For [Agent Network](../SPEC.md#it-teams-stage), adapt the existing [Chat request checks](../../apps/desktop/electron/runs.ts#L1262-L1313) to bind each inbox request to verified participants, organization, conversation, message ID and content. Keep acknowledgement, local run review and outgoing disclosure separate. | Use synthetic profiles and a fake relay only. Lose an acknowledgement, restart and retry. Expect one inbox item and zero automatic runs or replies. Reject changed content under an old ID. Keep [progress and errors local](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/gateway/bot_peer_notices.py#L1-L26). |

In a synthetic catalog of 12 tools with query, page and limit fields, the current MCP listing measured 7,275 bytes. Removing the parameter schemas and shortening the heading while keeping all names, hosts and fenced descriptions produced 3,279 bytes. This measured only the listing. Model accuracy, token use and latency remain unmeasured.

## What to keep in OpenAdminOS

Hermes Desktop runs a [separate agent server](https://github.com/NousResearch/hermes-agent/blob/355036fdea317c716661a395dab01ac814693005/apps/desktop/README.md#L121-L138). Keep the existing Electron host, provider adapters, organization checks and audit trail. Avoid adding a second runtime, inbound control through notification channels, automatic skill edits or unattended writes. Keep local inference local, hosted sends explicit, and every write subject to diff review and destructive confirmation where required.

**Evidence boundary.** I inspected the pinned Hermes source and tests without running Hermes. The OpenAdminOS checks used Node 26, synthetic profiles, a simulated connector and a loopback model server. All 208 existing tests in the delivery, LM Studio, Lemonade, Chat loop, MCP Chat and SQLite store suites passed. The reproductions above were separate probes. No live tenant, external recipient, real model or Electron UI was involved.
