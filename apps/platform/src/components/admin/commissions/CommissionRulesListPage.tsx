import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { CommissionRulesManager } from "./CommissionRulesManager";

export function CommissionRulesListPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Commission rules"
        description="Rates and fixed amounts that decide what affiliates earn on each paid order item."
      />
      <CommissionRulesManager />
    </PageContainer>
  );
}
