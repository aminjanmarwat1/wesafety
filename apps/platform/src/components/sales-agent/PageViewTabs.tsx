import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatNumber } from "@/lib/format";

/**
 * Page-level tabs for a module's views (e.g. All · Pending · Available · Paid). The sidebar
 * only lists modules; switching a view here keeps you on the same page. Same segmented look
 * as the Admin module tabs.
 */
export function PageViewTabs<T extends string>({
  label,
  value,
  tabs,
  onChange,
  className,
}: {
  label: string;
  value: T;
  tabs: { value: T; label: string; count?: number | undefined }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as T)} className={className}>
      <TabsList aria-label={label}>
        {tabs.map((t) => (
          <TabsTrigger key={t.value} value={t.value} className="gap-1.5">
            {t.label}
            {t.count !== undefined ? (
              <span className="tabular text-[11px] font-normal text-muted-foreground">
                {formatNumber(t.count)}
              </span>
            ) : null}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
