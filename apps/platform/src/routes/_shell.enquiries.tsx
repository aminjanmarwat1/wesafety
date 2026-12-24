import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { EnquiriesPage } from "@/components/super-admin/enquiries/EnquiriesPage";
import {
  DEFAULT_DIR,
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  type EnquiryViewState,
} from "@/components/super-admin/enquiries/enquiryMeta";
import {
  COURSE_REQUESTS,
  ENQUIRY_STATUSES,
  type CourseRequest,
  type EnquiryGroup,
  type EnquirySort,
  type EnquiryStatus,
  type SortDir,
} from "@/api/enquiries";
import type { RawSearch } from "@/lib/adminSearch";

/**
 * The page URL holds the view only: tab, filters, sort, page and the open enquiry's public id. Search text is kept
 * out of it on purpose (it is often an email address or phone number and would end up in browser history).
 */
interface EnquiriesSearch {
  group?: Exclude<EnquiryGroup, "active"> | undefined;
  status?: EnquiryStatus | undefined;
  market?: string | undefined;
  type?: string | undefined;
  /** Stage 1.3.12: course request filter, and course enquiries without an active platform course. */
  request?: CourseRequest | undefined;
  course?: "unlinked" | undefined;
  sort?: EnquirySort | undefined;
  dir?: SortDir | undefined;
  page?: number | undefined;
  size?: number | undefined;
  /** Enquiry open in the details drawer (UUID). */
  enquiry?: string | undefined;
}

const SORTS: EnquirySort[] = ["created", "name", "status", "market", "type"];
const MARKETS = ["vn", "pk"];
const TYPES = [
  "contact",
  "course_interest",
  "quotation",
  "callback",
  "consultant",
  "partner",
  "careers_candidate",
  "careers_employer",
  "careers_expert",
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Super Admin → Enquiries (Stage 1.3.9). Inside the Super Admin layout (`_shell`), so its guard protects it. */
export const Route = createFileRoute("/_shell/enquiries")({
  head: () => ({
    meta: [
      { title: "Enquiries — TST Platform" },
      {
        name: "description",
        content: "Website enquiries waiting for assignment, and their follow-up.",
      },
    ],
  }),
  validateSearch: (s: RawSearch): EnquiriesSearch => {
    const page = Number(s["page"]);
    const size = Number(s["size"]);
    const enquiry = s["enquiry"];
    return {
      group: s["group"] === "closed" || s["group"] === "all" ? s["group"] : undefined,
      status: ENQUIRY_STATUSES.find((x) => x === s["status"]),
      market: MARKETS.find((x) => x === s["market"]),
      type: TYPES.find((x) => x === s["type"]),
      request: COURSE_REQUESTS.find((x) => x === s["request"]),
      course: s["course"] === "unlinked" ? "unlinked" : undefined,
      sort: SORTS.find((x) => x === s["sort"]),
      dir: s["dir"] === "asc" || s["dir"] === "desc" ? s["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 && page < 100000 ? page : undefined,
      size: PAGE_SIZES.find((x) => x === size && x !== DEFAULT_PAGE_SIZE),
      enquiry: typeof enquiry === "string" && UUID.test(enquiry) ? enquiry : undefined,
    };
  },
  component: EnquiriesRoute,
});

function toState(s: EnquiriesSearch): EnquiryViewState {
  const sort = s.sort ?? "created";
  return {
    group: s.group ?? "active",
    status: s.status ?? "all",
    market: s.market ?? "all",
    type: s.type ?? "all",
    request: s.request ?? "all",
    course: s.course ?? "all",
    sort,
    dir: s.dir ?? DEFAULT_DIR[sort],
    page: s.page ?? 1,
    size: s.size ?? DEFAULT_PAGE_SIZE,
  };
}

function EnquiriesRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<EnquiryViewState>) =>
      void navigate({
        search: (prev) => {
          const next = { ...toState(prev), ...patch };
          return {
            enquiry: prev.enquiry,
            group: next.group === "active" ? undefined : next.group,
            status: next.status === "all" ? undefined : next.status,
            market: next.market === "all" ? undefined : next.market,
            type: next.type === "all" ? undefined : next.type,
            request: next.request === "all" ? undefined : next.request,
            course: next.course === "all" ? undefined : next.course,
            sort: next.sort === "created" ? undefined : next.sort,
            dir: next.dir === DEFAULT_DIR[next.sort] ? undefined : next.dir,
            page: next.page > 1 ? next.page : undefined,
            size: next.size === DEFAULT_PAGE_SIZE ? undefined : next.size,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onOpen = useCallback(
    (id: string | null) =>
      void navigate({ search: (prev) => ({ ...prev, enquiry: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <EnquiriesPage
      state={toState(search)}
      onChange={onChange}
      enquiryId={search.enquiry ?? null}
      onOpen={onOpen}
    />
  );
}
