import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Clock, Headset, Mail, MessageCircle, Phone, FileText } from "lucide-react";
import type { HelpMeta } from "@/api/help";
import type { HelpArticleSummary, HelpCategory } from "@/content/help/adminHelp";
import { useHelpMeta } from "@/hooks/useHelp";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { CATEGORY_ICON, CATEGORY_TONE, TICKET_STATUS, categoryLabel, helpSearch } from "./helpMeta";

export function CategoryIcon({
  category,
  size = "md",
}: {
  category: HelpCategory;
  size?: "sm" | "md" | "lg";
}) {
  const Icon = CATEGORY_ICON[category];
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-lg",
        CATEGORY_TONE[category],
        size === "sm" ? "size-7" : size === "md" ? "size-9" : "size-11 rounded-xl",
      )}
      aria-hidden="true"
    >
      <Icon className={size === "lg" ? "size-5" : "size-4"} />
    </span>
  );
}

/** Wraps each query word found in `text` in a <mark>. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!terms.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${terms.join("|")})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        i % 2 ? (
          <mark key={i} className="rounded-sm bg-warning-soft px-0.5 text-foreground">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function ArticleRow({
  article,
  query = "",
  showCategory = true,
  compact = false,
  meta,
}: {
  article: HelpArticleSummary;
  query?: string;
  showCategory?: boolean;
  compact?: boolean;
  /** Replaces the read time (e.g. "Updated 2 days ago"). */
  meta?: string;
}) {
  return (
    <Link
      to="/admin/help"
      search={helpSearch({ view: "docs", article: article.slug, category: article.category })}
      className="group flex items-start gap-3 rounded-lg px-3 py-3 outline-none transition-colors hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
    >
      {compact ? (
        <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      ) : (
        <CategoryIcon category={article.category} size="sm" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground group-hover:text-primary">
          <Highlight text={article.title} query={query} />
        </span>
        {!compact ? (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            <Highlight text={article.summary} query={query} />
          </span>
        ) : null}
        <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
          {showCategory ? <span>{categoryLabel(article.category)}</span> : null}
          {showCategory ? <span aria-hidden="true">·</span> : null}
          <span>{meta ?? `${article.readMins} min read`}</span>
        </span>
      </span>
      <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

export function HelpCard({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={cn("rounded-xl border border-border bg-card shadow-card", className)}
    >
      <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The support contact channels configured on the server (none are shown if none are set). */
export function ContactChannels({ contact }: { contact: HelpMeta["contact"] }) {
  if (!contact) return null;
  return (
    <ul className="space-y-3 px-5 py-4 text-sm">
      {contact.email ? (
        <li className="flex items-start gap-3">
          <Mail className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <a href={`mailto:${contact.email}`} className="font-medium text-primary hover:underline">
            {contact.email}
          </a>
        </li>
      ) : null}
      {contact.phone ? (
        <li className="flex items-start gap-3">
          <Phone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="tabular font-medium">{contact.phone}</span>
        </li>
      ) : null}
      {contact.whatsapp ? (
        <li className="flex items-start gap-3">
          <MessageCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="tabular font-medium">WhatsApp {contact.whatsapp}</span>
        </li>
      ) : null}
      {contact.hours ? (
        <li className="flex items-start gap-3">
          <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="text-xs text-muted-foreground">{contact.hours}</span>
        </li>
      ) : null}
    </ul>
  );
}

export function ContactCard({ action }: { action?: ReactNode }) {
  const contact = useHelpMeta().data?.contact ?? null;
  return (
    <section
      aria-label="Contact support"
      className="overflow-hidden rounded-xl border border-border bg-card shadow-card"
    >
      <div className="border-b border-border bg-primary-soft/60 px-5 py-4 text-foreground">
        <div className="flex items-center gap-2">
          <Headset className="size-5" />
          <h2 className="text-sm font-semibold">Contact support</h2>
        </div>
        <p className="mt-1 text-xs opacity-90">
          Send a request from here — replies appear on the request and in your notifications.
        </p>
      </div>
      <ContactChannels contact={contact} />
      {action ? <div className="border-t border-border px-5 py-4">{action}</div> : null}
    </section>
  );
}
export function TicketStatusBadge({ status }: { status: keyof typeof TICKET_STATUS }) {
  const s = TICKET_STATUS[status];
  return <ToneBadge tone={s.tone} label={s.label} />;
}
