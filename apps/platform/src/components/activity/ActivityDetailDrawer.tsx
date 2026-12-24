import {
  ExternalLink,
  Copy,
  Check,
  Clock,
  User,
  Shield,
  Hash,
  Server,
  DollarSign,
  Layers,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/format";
import type { ActivityRecord } from "./activityTypes";
import {
  getActivityIcon,
  getActivityTypeBadge,
  getActivityStatusBadge,
  getActivityIconContainerClass,
} from "./activityIcons";

interface ActivityDetailDrawerProps {
  activity: ActivityRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ActivityDetailDrawer({ activity, open, onOpenChange }: ActivityDetailDrawerProps) {
  const [copied, setCopied] = useState(false);

  const navigate = useNavigate();

  if (!activity) return null;

  const handleCopyId = () => {
    navigator.clipboard.writeText(activity.id);
    setCopied(true);
    toast.success("Activity ID copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleNavigateRelated = () => {
    if (activity.relatedUrl) void navigate({ href: activity.relatedUrl });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-md w-full p-0 flex flex-col h-full bg-background border-l border-border">
        {/* Header */}
        <div className="p-6 border-b border-border bg-muted/20">
          <div className="flex items-center gap-3">
            <div
              className={`grid size-10 place-items-center rounded-xl border ${getActivityIconContainerClass(
                activity.severity,
              )}`}
            >
              {getActivityIcon(activity.type, "size-5")}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold text-muted-foreground">
                  {activity.id}
                </span>
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="text-muted-foreground hover:text-foreground transition-colors"
                  title="Copy ID"
                >
                  {copied ? (
                    <Check className="size-3 text-emerald-600" />
                  ) : (
                    <Copy className="size-3" />
                  )}
                </button>
              </div>
              <h2 className="text-base font-semibold text-foreground truncate mt-0.5">
                {activity.action}
              </h2>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2">
            {getActivityTypeBadge(activity.type)}
            {getActivityStatusBadge(activity.status)}
          </div>
        </div>

        {/* Scrollable details */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Description */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
              Event Details
            </h4>
            <p className="text-sm text-foreground bg-muted/30 p-3 rounded-lg border border-border/60 leading-relaxed">
              {activity.description}
            </p>
          </div>

          <Separator />

          {/* Actor info */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
              Actor & Context
            </h4>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <User className="size-3.5" /> Performed By
                </span>
                <p className="text-sm font-medium text-foreground">{activity.user}</p>
              </div>
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Shield className="size-3.5" /> Role
                </span>
                <p className="text-sm font-medium text-foreground">{activity.role}</p>
              </div>
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Clock className="size-3.5" /> Timestamp
                </span>
                <p className="text-sm font-medium text-foreground">{activity.timestamp}</p>
              </div>
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Server className="size-3.5" /> IP Address
                </span>
                <p className="text-sm font-mono text-xs font-medium text-foreground">
                  {activity.ipAddress}
                </p>
              </div>
            </div>
          </div>

          <Separator />

          {/* Related Entity */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
              Related Entity
            </h4>
            <div className="rounded-lg border border-border p-3.5 bg-muted/10 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Entity Type</span>
                <span className="text-xs font-medium text-foreground">{activity.entityType}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Reference ID</span>
                <span className="text-xs font-mono font-semibold text-foreground">
                  {activity.entityId}
                </span>
              </div>
              {activity.amount !== undefined && (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Monetary Amount</span>
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(activity.amount)}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="p-4 border-t border-border bg-muted/20 flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="flex-1"
          >
            Close
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleNavigateRelated}
            disabled={!activity.relatedUrl}
            className="flex-1 gap-1.5"
          >
            <span>View Related Record</span>
            <ExternalLink className="size-3.5" />
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
