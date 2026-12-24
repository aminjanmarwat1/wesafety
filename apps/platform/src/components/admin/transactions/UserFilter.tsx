import { useState } from "react";
import { Check, ChevronsUpDown, UserRound, X } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { LedgerUserRole } from "@/api/transactions";
import { ROLE_LABEL } from "./transactionMeta";

type Option = { id: string; name: string; role: LedgerUserRole };

/** Searchable picker for one user (student, affiliate or sales agent). */
export function UserFilter({
  value,
  options,
  onChange,
  className,
}: {
  value: string;
  options: Option[];
  onChange: (userId: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.id === value) ?? null;
  const groups = (["student", "affiliate", "sales_agent"] as const).map((role) => ({
    role,
    items: options.filter((o) => o.role === role),
  }));

  return (
    <div className={cn("relative", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-label="User"
            className="flex h-9 w-full items-center gap-1.5 rounded-md border border-input bg-transparent px-3 pr-8 text-left text-xs shadow-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <UserRound className="size-3.5 shrink-0 text-muted-foreground" />
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                !selected && value === "all" && "text-foreground",
              )}
            >
              {selected ? selected.name : value === "all" ? "All users" : value}
            </span>
            {value === "all" ? (
              <ChevronsUpDown className="absolute right-2.5 size-3.5 text-muted-foreground" />
            ) : null}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-0">
          <Command
            filter={(v, search) => {
              const o = options.find((x) => x.id === v);
              const hay = o ? `${o.name} ${o.id}`.toLowerCase() : v.toLowerCase();
              return hay.includes(search.toLowerCase().trim()) ? 1 : 0;
            }}
          >
            <CommandInput placeholder="Search a name or ID…" />
            <CommandList className="max-h-72">
              <CommandEmpty>No users found.</CommandEmpty>
              {groups
                .filter((g) => g.items.length)
                .map((g) => (
                  <CommandGroup key={g.role} heading={`${ROLE_LABEL[g.role]}s`}>
                    {g.items.map((o) => (
                      <CommandItem
                        key={o.id}
                        value={o.id}
                        onSelect={() => {
                          onChange(o.id);
                          setOpen(false);
                        }}
                      >
                        <Check
                          className={cn("size-4", o.id === value ? "opacity-100" : "opacity-0")}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{o.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {o.id}
                          </span>
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value !== "all" ? (
        <button
          type="button"
          onClick={() => onChange("all")}
          aria-label="Clear user filter"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
