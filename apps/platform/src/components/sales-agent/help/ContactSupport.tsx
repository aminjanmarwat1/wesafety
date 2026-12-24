import { PartnerContactView } from "../../support/PartnerContactView";
import type { TicketCategory } from "./helpMeta";

/** Contact Support for sales agents: real support requests (see PartnerContactView). */
export function ContactView({
  topic,
  requestId,
  onRequest,
}: {
  topic: TicketCategory | null;
  requestId: string | null;
  onRequest: (id: string | null) => void;
}) {
  return (
    <PartnerContactView
      topic={topic}
      description="Tell us what's going on and TST Support will reply on your request."
      subjectPlaceholder="e.g. Payment for my order isn't verified yet"
      messageHint="Include any IDs (lead, order, commission, payout) and what you expected."
      openId={requestId}
      onOpen={onRequest}
    />
  );
}
