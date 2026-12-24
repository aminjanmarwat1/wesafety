import { useRef, useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface QuickActionSearchProps {
  query: string;
  onQueryChange: (query: string) => void;
}

export function QuickActionSearch({ query, onQueryChange }: QuickActionSearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isMac, setIsMac] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setIsMac(/(Mac|iPhone|iPod|iPad)/i.test(navigator.platform || ""));
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <div className="relative w-full max-w-xl">
      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
      <Input
        ref={inputRef}
        type="text"
        placeholder="Search quick actions... (try 'student', 'payment', 'partner')"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        className="h-11 pl-10 pr-24 rounded-xl border-border bg-card text-sm shadow-xs focus-visible:ring-1 focus-visible:ring-primary"
      />

      <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
        {query ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              onQueryChange("");
              inputRef.current?.focus();
            }}
            className="size-7 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </Button>
        ) : null}

        <kbd className="pointer-events-none hidden sm:inline-flex h-6 select-none items-center gap-1 rounded border border-border bg-muted/60 px-1.5 font-mono text-[11px] font-medium text-muted-foreground">
          {isMac ? "⌘ K" : "Ctrl K"}
        </kbd>
      </div>
    </div>
  );
}
