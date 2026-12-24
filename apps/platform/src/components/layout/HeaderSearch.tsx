import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { NavItem } from "@/config/navigation";
import { cn } from "@/lib/utils";

export interface SearchGroup {
  label: string;
  items: NavItem[];
}

/**
 * Minimal global search for the header: a quiet pill that opens a ⌘K palette of
 * the portal's pages, grouped like the sidebar. Enter opens the page.
 */
export function HeaderSearch({
  groups,
  placeholder = "Search pages…",
  className,
}: {
  groups: SearchGroup[];
  placeholder?: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search"
        className={cn(
          "group inline-flex h-9 min-w-0 items-center gap-2 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-sm text-subtle-foreground outline-none transition-colors duration-150 hover:border-border-strong hover:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/20",
          className,
        )}
      >
        <Search className="size-4 shrink-0" />
        <span className="hidden min-w-0 flex-1 truncate text-left md:inline">{placeholder}</span>
        <kbd className="pointer-events-none ml-auto hidden rounded border border-border bg-surface px-1.5 py-px font-sans text-[10px] font-medium text-subtle-foreground md:inline">
          ⌘K
        </kbd>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder={placeholder} />
        <CommandList>
          <CommandEmpty>No pages match.</CommandEmpty>
          {groups.map((g) => (
            <CommandGroup key={g.label} heading={g.label}>
              {g.items
                .filter((i) => i.path)
                .map((i) => (
                  <CommandItem
                    key={i.path}
                    value={`${g.label} ${i.title}`}
                    onSelect={() => {
                      setOpen(false);
                      void navigate({ to: i.path as never });
                    }}
                  >
                    <i.icon className="size-4 text-muted-foreground" />
                    {i.title}
                  </CommandItem>
                ))}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}
