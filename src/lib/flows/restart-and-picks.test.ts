import { expect, it, vi } from "vitest";
import { createFakeDb } from "./fake-db.test-helper";

const h = vi.hoisted(() => ({ db: null as unknown, sent: [] as string[] }));
vi.mock("./admin-client", () => ({ supabaseAdmin: () => h.db }));
vi.mock("./meta-send", () => ({
  engineSendText: async (a: { text: string }) => {
    h.sent.push(a.text);
    return { whatsapp_message_id: "x" };
  },
  engineSendInteractiveList: async () => ({ whatsapp_message_id: "x" }),
}));

import { dispatchInboundToFlows } from "./engine";
import type { ParsedInbound } from "./types";

it("restarts a first-message flow on its keyword and adds up the picks", async () => {
  h.db = createFakeDb({
    flows: [{
      id: "f", account_id: "a", user_id: "u", status: "active",
      trigger_type: "first_inbound_message",
      trigger_config: { keywords: ["menu"], match_type: "exact" },
      entry_node_id: "pick", fallback_policy: {},
    }],
    flow_nodes: [
      {
        flow_id: "f", node_key: "pick", node_type: "send_list",
        config: {
          text: "?", button_label: "?", var_key: "service",
          sections: [{ rows: [
            { reply_id: "more", title: "Sofa", next_node_key: "pick" },
            { reply_id: "done", title: "Chair", next_node_key: "summary" },
          ] }],
        },
      },
      { flow_id: "f", node_key: "summary", node_type: "send_message", config: { text: "{{vars.service}}", next_node_key: "end" } },
      { flow_id: "f", node_key: "end", node_type: "end", config: {} },
    ],
  });
  let id = 0;
  const send = (message: Record<string, string>) =>
    dispatchInboundToFlows({
      accountId: "a", userId: "u", contactId: "c", conversationId: "v",
      isFirstInboundMessage: false,
      message: { ...message, meta_message_id: `m${++id}` } as ParsedInbound,
    });

  expect((await send({ kind: "text", text: "o menu de vocês" })).consumed).toBe(false);
  expect((await send({ kind: "text", text: " Menu " })).consumed).toBe(true);
  await send({ kind: "interactive_reply", reply_id: "more", reply_title: "Sofa" });
  await send({ kind: "interactive_reply", reply_id: "done", reply_title: "Chair" });
  expect(h.sent).toEqual(["Sofa, Chair"]);
});
