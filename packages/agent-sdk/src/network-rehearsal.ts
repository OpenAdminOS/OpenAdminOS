/** Available only in a development desktop with the synthetic relay enabled. */
export type RehearsalAction = "inspect" | "lose-ack" | "receive" | "run" | "review" | "send" | "revoke" | "reset";
export interface RehearsalState {
  request: string;
  received: boolean;
  acknowledged: boolean;
  revoked: boolean;
  result?: string;
  reviewedReply?: string;
  sent: boolean;
}
