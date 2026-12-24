import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  LifeBuoy,
  Mail,
  MessageSquare,
  Phone,
  Search,
  SearchX,
  X,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import {
  HELP_CATEGORIES,
  POPULAR_FAQS,
  buildStudentFaqs,
  type HelpCategoryId,
  type HelpFaq,
} from "@/content/help/studentHelp";
import { useHelpMeta, useMyRequests } from "@/hooks/useHelp";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { RequestDrawer } from "../../support/RequestDrawer";
import { STATUS_TONE } from "../../support/supportMeta";
import { ago } from "../studentMeta";
import { ContactSupportForm } from "./ContactSupportForm";
import { CATEGORY_ICON } from "./helpMeta";

const categoryTitle = (id: HelpCategoryId) => HELP_CATEGORIES.find((c) => c.id === id)!.title;

/** Bold the matched words in a question. */
function Highlight({ text, query }: { text: string; query: string }) {
  const words = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 1);
  if (!words.length) return <>{text}</>;
  const pattern = new RegExp(
    `(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "gi",
  );
  return (
    <>
      {text.split(pattern).map((part, i) =>
        words.includes(part.toLowerCase()) ? (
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

function matches(f: HelpFaq, query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${f.question} ${f.answer.join(" ")} ${categoryTitle(f.category)}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

function FaqList({
  faqs,
  query,
  showCategory,
}: {
  faqs: HelpFaq[];
  query: string;
  showCategory: boolean;
}) {
  return (
    <Accordion
      type="multiple"
      className="divide-y divide-border rounded-xl border border-border bg-card"
    >
      {faqs.map((f) => (
        <AccordionItem key={f.id} value={f.id} className="border-0 px-5">
          <AccordionTrigger className="gap-3 py-4 text-left hover:no-underline">
            <span className="min-w-0">
              <span className="block text-sm font-medium">
                <Highlight text={f.question} query={query} />
              </span>
              {showCategory ? (
                <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                  {categoryTitle(f.category)}
                </span>
              ) : null}
            </span>
          </AccordionTrigger>
          <AccordionContent className="space-y-2.5 pb-4 text-sm leading-relaxed text-muted-foreground">
            {f.answer.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            {f.link ? (
              <Link
                to={f.link.to}
                className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                {f.link.label}
                <ArrowRight className="size-3.5" />
              </Link>
            ) : null}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

function SideCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export function StudentHelpPage({
  query,
  category,
  onChange,
  requestId,
  onRequest,
}: {
  query: string;
  category: HelpCategoryId | null;
  onChange: (patch: { q?: string; category?: HelpCategoryId | null }) => void;
  /** One of your support requests, open in a drawer. */
  requestId: string | null;
  onRequest: (id: string | null) => void;
}) {
  const meta = useHelpMeta().data;
  const mine = useMyRequests();
  const tickets = mine.data?.items ?? [];
  const HELP_FAQS = useMemo(() => buildStudentFaqs(meta?.facts ?? {}), [meta]);
  const contact = meta?.contact ?? null;
  const [text, setText] = useState(query);
  const [synced, setSynced] = useState(query);
  const [contactSubject, setContactSubject] = useState("");
  const [formKey, setFormKey] = useState(0);
  if (query !== synced) {
    setSynced(query);
    setText(query);
  }
  useEffect(() => {
    if (text === query) return;
    const t = setTimeout(() => onChange({ q: text }), 250);
    return () => clearTimeout(t);
  }, [text, query, onChange]);

  const q = text.trim();
  const results = useMemo(() => (q ? HELP_FAQS.filter((f) => matches(f, q)) : []), [q, HELP_FAQS]);
  const list = q
    ? results
    : category
      ? HELP_FAQS.filter((f) => f.category === category)
      : POPULAR_FAQS.map((id) => HELP_FAQS.find((f) => f.id === id)).filter((f) => f !== undefined);

  const contactUs = (subject = "") => {
    setContactSubject(subject);
    setFormKey((k) => k + 1);
    requestAnimationFrame(() => {
      document.getElementById("contact")?.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(
        () => document.getElementById("ticket-subject")?.focus({ preventScroll: true }),
        400,
      );
    });
  };

  return (
    <PageContainer>
      <PageHeader title="Help & Support" description="Find answers or contact our support team." />

      <div className="space-y-8">
        {/* Search */}
        <section
          aria-label="Search help"
          className="relative overflow-hidden rounded-xl border border-border bg-gradient-to-br from-primary-soft/70 via-card to-card px-5 py-8 sm:px-10 sm:py-10"
        >
          <div
            className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full border-[28px] border-primary/5"
            aria-hidden="true"
          />
          <div className="relative mx-auto max-w-2xl text-center">
            <p className="text-lg font-semibold tracking-[-0.01em] sm:text-xl">
              Hi, how can we help you today?
            </p>
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Search help articles"
                placeholder="How can we help?"
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="h-12 rounded-xl bg-card pl-12 pr-10 text-base shadow-card"
              />
              {text ? (
                <button
                  type="button"
                  onClick={() => setText("")}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
                >
                  <X className="size-4" />
                </button>
              ) : null}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Try “start course”, “certificate”, “refund” or “points”.
            </p>
          </div>
        </section>

        {q ? (
          <section aria-labelledby="results-title">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="results-title" className="text-[15px] font-semibold" aria-live="polite">
                {results.length
                  ? `${results.length} answer${results.length === 1 ? "" : "s"} for “${q}”`
                  : `No answers for “${q}”`}
              </h2>
              <Button variant="ghost" size="sm" className="h-8" onClick={() => setText("")}>
                Clear search
              </Button>
            </div>
            {results.length ? (
              <FaqList faqs={results} query={q} showCategory />
            ) : (
              <div className="rounded-xl border border-border bg-card py-8">
                <EmptyState
                  icon={<SearchX className="size-5" />}
                  title="We couldn't find an answer"
                  description="Try different words, or send us a request and we'll help."
                  action={
                    <Button size="sm" onClick={() => contactUs(q)}>
                      <MessageSquare className="size-4" />
                      Contact support
                    </Button>
                  }
                />
              </div>
            )}
          </section>
        ) : (
          <>
            <section aria-labelledby="topics-title">
              <h2 id="topics-title" className="mb-3 text-[15px] font-semibold">
                Browse by topic
              </h2>
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {HELP_CATEGORIES.map((c) => {
                  const Icon = CATEGORY_ICON[c.id];
                  const count = HELP_FAQS.filter((f) => f.category === c.id).length;
                  const active = category === c.id;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChange({ category: active ? null : c.id })}
                        className={cn(
                          "group flex w-full items-center gap-3.5 rounded-xl border bg-card p-4 text-left outline-none transition-all duration-150 hover:shadow-card focus-visible:ring-2 focus-visible:ring-ring/30",
                          active ? "border-primary/50 bg-primary-soft/40" : "border-border",
                        )}
                      >
                        <span
                          className={cn(
                            "grid size-10 shrink-0 place-items-center rounded-lg",
                            active
                              ? "bg-primary text-primary-foreground"
                              : "bg-primary-soft text-primary",
                          )}
                        >
                          <Icon className="size-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold">{c.title}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {c.description}
                          </span>
                        </span>
                        <span className="tabular shrink-0 text-[11px] text-muted-foreground">
                          {count} articles
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section aria-labelledby="faq-title">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="faq-title" className="text-[15px] font-semibold">
                  {category ? categoryTitle(category) : "Popular questions"}
                </h2>
                {category ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8"
                    onClick={() => onChange({ category: null })}
                  >
                    <ArrowLeft className="size-3.5" />
                    All topics
                  </Button>
                ) : null}
              </div>
              <FaqList faqs={list} query="" showCategory={!category} />
            </section>
          </>
        )}

        {/* Contact */}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section
            id="contact"
            aria-labelledby="contact-title"
            className="scroll-mt-20 rounded-xl border border-border bg-card p-5 sm:p-6"
          >
            <div className="mb-5 flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
                <LifeBuoy className="size-5" />
              </span>
              <div>
                <h2 id="contact-title" className="text-[15px] font-semibold">
                  Contact Support
                </h2>
                <p className="text-sm text-muted-foreground">
                  Can't find what you need? Send us a request — replies appear on the request and in
                  your notifications.
                </p>
              </div>
            </div>
            <ContactSupportForm
              key={formKey}
              defaultCategory={category ?? ""}
              defaultSubject={contactSubject}
              onSent={onRequest}
            />
          </section>

          <div className="space-y-4">
            <SideCard title="Your requests">
              {tickets.length ? (
                <ul className="space-y-3" aria-label="Your support requests">
                  {tickets.slice(0, 5).map((t) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() => onRequest(t.id)}
                        className="w-full rounded-lg border border-border/80 p-3 text-left outline-none transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring/30"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {t.id}
                          </span>
                          <ToneBadge tone={STATUS_TONE[t.status]} label={t.statusLabel} />
                        </div>
                        <p className="mt-1 truncate text-sm font-medium" title={t.subject}>
                          {t.subject}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {t.categoryLabel} · {t.priorityLabel} · {ago(t.updatedAt)}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {mine.loading ? "Loading…" : "You haven't sent any requests yet."}
                </p>
              )}
            </SideCard>
            {contact ? (
              <SideCard title="Other ways to reach us">
                <ul className="space-y-3 text-sm">
                  {contact.email ? (
                    <li className="flex items-start gap-2.5">
                      <Mail className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <a
                        href={`mailto:${contact.email}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {contact.email}
                      </a>
                    </li>
                  ) : null}
                  {contact.phone ? (
                    <li className="flex items-start gap-2.5">
                      <Phone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <span className="font-medium">{contact.phone}</span>
                    </li>
                  ) : null}
                  {contact.whatsapp ? (
                    <li className="flex items-start gap-2.5">
                      <MessageSquare className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <span className="font-medium">WhatsApp {contact.whatsapp}</span>
                    </li>
                  ) : null}
                  {contact.hours ? (
                    <li className="flex items-start gap-2.5">
                      <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <span className="text-muted-foreground">{contact.hours}</span>
                    </li>
                  ) : null}
                </ul>
              </SideCard>
            ) : null}{" "}
          </div>
        </div>
      </div>
      <RequestDrawer id={requestId} onClose={() => onRequest(null)} />
    </PageContainer>
  );
}
