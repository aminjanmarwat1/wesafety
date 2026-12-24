import { PartnerContactView } from "../../support/PartnerContactView";
import type { TicketCategory } from "./helpMeta";

/** Contact Support for affiliates: real support requests (see PartnerContactView). */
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
      subjectPlaceholder="e.g. Referral not showing in my list"
      messageHint="Include any IDs (referral, commission, payout) and what you expected."
      openId={requestId}
      onOpen={onRequest}
    />
  );
}
