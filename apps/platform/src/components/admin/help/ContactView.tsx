import { useState } from "react";
import { MessageSquareText, Paperclip } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import type { HelpCategory } from "@/content/help/adminHelp";
import { useHelpArticle } from "@/hooks/useAdminHelp";
import { useMyRequests } from "@/hooks/useHelp";
import { cn } from "@/lib/utils";
import { RequestDrawer } from "../../support/RequestDrawer";
import { supportDate } from "../../support/supportMeta";
import { ContactCard, HelpCard, TicketStatusBadge } from "./HelpBits";
import { SupportForm } from "./SupportForm";

/** The request category that fits a guide's topic (Admin request categories). */
const TICKET_FOR: Partial<Record<HelpCategory, string>> = {
  commissions: "payouts",
  wallets: "payouts",
  orders: "orders",
  account: "access",
  "getting-started": "access",
};

function Requests() {
  const q = useMyRequests();
  const [filter, setFilter] = useState<"open" | "all">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const list = (q.data?.items ?? []).filter((t) => filter === "all" || t.status !== "resolved");
  return (
    <section
      id="support-requests"
      tabIndex={-1}
      aria-labelledby="support-requests-title"
      className="scroll-mt-24 rounded-xl border border-border bg-card shadow-card outline-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <h2 id="support-requests-title" className="text-sm font-semibold">
            Your requests
          </h2>
          <p className="text-xs text-muted-foreground">
            Requests you've sent and their latest reply. Open one to follow the conversation.
          </p>
        </div>
        <div
          role="radiogroup"
          aria-label="Show"
          className="flex rounded-lg border border-border p-0.5"
        >
          {(["all", "open"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filter === f ? "bg-primary-soft text-primary" : "text-muted-foreground",
              )}
            >
              {f === "all" ? "All" : "Open"}
            </button>
          ))}
        </div>
      </div>
      {q.error ? (
        <div className="py-8">
          <ErrorState onRetry={q.refetch} />
        </div>
      ) : q.loading ? (
        <div className="space-y-3 p-5" aria-busy="true">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : list.length === 0 ? (
        <div className="py-6">
          <EmptyState
            icon={<MessageSquareText className="size-5 text-muted-foreground" />}
            title={filter === "open" ? "No open requests" : "No requests yet"}
            description="Requests you send will appear here."
          />
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {list.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => setOpenId(t.id)}
                className="w-full px-5 py-4 text-left outline-none hover:bg-surface/60 focus-visible:bg-surface"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{t.subject}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-mono">{t.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.categoryLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium">{t.priorityLabel} priority</span>
                      {t.attachments ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5">
                            <Paperclip className="size-3" />
                            {t.attachments}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                    <TicketStatusBadge status={t.status} />
                    <span className="text-[11px] text-muted-foreground">
                      Updated {supportDate(t.updatedAt)}
                    </span>
                  </div>
                </div>
                {t.lastReply ? (
                  <p className="mt-2 line-clamp-2 rounded-lg border-l-2 border-primary/40 bg-surface/70 px-3 py-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">TST Support: </span>
                    {t.lastReply}
                  </p>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      <RequestDrawer id={openId} onClose={() => setOpenId(null)} />
    </section>
  );
}

export function ContactView({ about }: { about: string | null }) {
  const article = useHelpArticle(about);
  const a = article.data?.article;
  const waiting = Boolean(about) && article.loading;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5">
        <HelpCard
          title="Send a support request"
          description="Tell us what's going on — requests from Admins go to the Super Admin."
        >
          {waiting ? (
            <div className="space-y-4 p-5" aria-busy="true">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-36" />
            </div>
          ) : (
            <SupportForm
              key={a?.slug ?? "blank"}
              initialSubject={a ? `Question about “${a.title}”` : ""}
              initialCategory={a ? (TICKET_FOR[a.category] ?? "") : ""}
              aboutTitle={a?.title}
            />
          )}
        </HelpCard>
        <Requests />
      </div>
      <aside className="space-y-5">
        <ContactCard />
      </aside>
    </div>
  );
}
