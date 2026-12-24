import type { ReactNode } from "react";
import { Construction } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "./states";

export function ModulePlaceholder({
  module,
  nextUp,
  action,
}: {
  module: string;
  nextUp: string;
  action?: ReactNode | undefined;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card shadow-card">
      <EmptyState
        icon={<Construction className="size-5 text-primary" />}
        title={`${module} module coming next`}
        description={nextUp}
        action={
          action ?? (
            <Button variant="outline" size="sm">
              Preview design spec
            </Button>
          )
        }
      />
    </div>
  );
}
