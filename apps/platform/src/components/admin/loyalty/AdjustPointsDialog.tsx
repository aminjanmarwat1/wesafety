import { useEffect, useState } from "react";
import { Check, ChevronsUpDown, Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/api/client";
import { useLoyaltyMutations, useLoyaltyOptions, useMemberOptions } from "@/hooks/useLoyalty";
import { cn } from "@/lib/utils";
import { ChoiceChips, FormField } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import { TierBadge } from "./LoyaltyBits";
import { ADJUST_REASONS, pts } from "./loyaltyMeta";

type Errors = Partial<Record<"member" | "points" | "reason" | "note", string | undefined>>;

export function AdjustPointsDialog({
  open,
  initialMemberId,
  onClose,
}: {
  open: boolean;
  initialMemberId?: string | undefined;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);
  const options = useMemberOptions(open, query);
  const limit = useLoyaltyOptions(open).data?.limits.adjust ?? null;
  const { adjustPoints } = useLoyaltyMutations();
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [picked, setPicked] = useState<{
    id: string;
    name: string;
    tier: "Bronze" | "Silver" | "Gold" | "Platinum";
    balance: number;
  } | null>(null);
  const [memberId, setMemberId] = useState("");
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const key = open ? `open-${initialMemberId ?? ""}` : null;
  if (key !== openedFor) {
    setOpenedFor(key);
    setMemberId(initialMemberId ?? "");
    setSearch(initialMemberId ?? "");
    setPicked(null);
    setIdempotencyKey(crypto.randomUUID());
    setDirection("add");
    setAmount("");
    setReason("");
    setNote("");
    setErrors({});
  }
  const member =
    (picked?.id === memberId ? picked : null) ??
    options.data?.find((m) => m.id === memberId) ??
    null;
  const value = Number(amount.replace(/,/g, ""));
  const signed = direction === "add" ? value : -value;
  const clear = (k: keyof Errors) => setErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));

  async function submit() {
    const found: Errors = {};
    if (!memberId) found.member = "Choose a member.";
    if (!amount.trim() || !Number.isInteger(value) || value < 1)
      found.points = "Enter a whole number of points.";
    else if (limit !== null && value > limit)
      found.points = `Adjustments over ${pts(limit)} need a Super Admin.`;
    else if (direction === "remove" && member && value > member.balance)
      found.points = `${member.name} only has ${pts(Math.max(0, member.balance))} available.`;
    if (!reason) found.reason = "Choose a reason.";
    if (note.trim().length < 5) found.note = "Add a short note (at least 5 characters).";
    setErrors(found);
    const first = (["member", "points", "reason", "note"] as const).find((k) => found[k]);
    if (first) return focusById(`adj-pts-${first}`);
    setBusy(true);
    try {
      await adjustPoints(memberId, {
        direction,
        points: value,
        reason,
        notes: note.trim(),
        idempotencyKey,
      });
      toast.success(
        `${direction === "add" ? "Added" : "Removed"} ${pts(value)} ${direction === "add" ? "to" : "from"} ${member?.name}.`,
      );
      onClose();
    } catch (error) {
      const first = error instanceof ApiError ? error.firstField : null;
      if (first) {
        const field = (
          first[0] === "notes" ? "note" : first[0] === "direction" ? "points" : first[0]
        ) as keyof Errors;
        setErrors({ [field]: first[1] });
        focusById(`adj-pts-${field}`);
      } else toast.error(error instanceof Error ? error.message : "Couldn't adjust the points.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust points</DialogTitle>
          <DialogDescription>
            Add or remove points for a member. It shows in their points history with your name.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormField id="adj-pts-member" label="Member" required error={errors.member}>
            <Popover open={picker} onOpenChange={setPicker}>
              <PopoverTrigger asChild>
                <button
                  id="adj-pts-member"
                  type="button"
                  role="combobox"
                  aria-expanded={picker}
                  aria-invalid={Boolean(errors.member)}
                  className={cn(
                    "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-left text-sm shadow-xs outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    errors.member && "border-destructive",
                  )}
                >
                  {member ? (
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate">{member.name}</span>
                      <TierBadge tier={member.tier} />
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      {options.loading ? "Loading members…" : "Search by name, ID or email"}
                    </span>
                  )}
                  <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
                <Command shouldFilter={false}>
                  <CommandInput
                    placeholder="Type a name, ID or email…"
                    value={search}
                    onValueChange={setSearch}
                  />
                  <CommandList className="max-h-64">
                    <CommandEmpty>No members found.</CommandEmpty>
                    <CommandGroup>
                      {options.data?.map((o) => (
                        <CommandItem
                          key={o.id}
                          value={o.id}
                          onSelect={() => {
                            setMemberId(o.id);
                            setPicked(o);
                            clear("member");
                            setPicker(false);
                          }}
                        >
                          <Check
                            className={cn(
                              "size-4",
                              o.id === memberId ? "opacity-100" : "opacity-0",
                            )}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{o.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {o.id} · {pts(o.balance)}
                            </span>
                          </span>
                          <TierBadge tier={o.tier} />
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </FormField>
          <ChoiceChips<"add" | "remove">
            id="adj-pts-direction"
            label="Type"
            value={direction}
            onChange={(d) => {
              setDirection(d);
              clear("points");
            }}
            options={[
              { value: "add", label: "Add points", description: "Credit the member" },
              { value: "remove", label: "Remove points", description: "Deduct from the balance" },
            ]}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              id="adj-pts-points"
              label="Points"
              required
              error={errors.points}
              hint={limit !== null ? `Up to ${pts(limit)}` : undefined}
            >
              <Input
                {...inputA11y("adj-pts-points", errors.points)}
                inputMode="numeric"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  clear("points");
                }}
                placeholder="200"
              />
            </FormField>
            <FormField id="adj-pts-reason" label="Reason" required error={errors.reason}>
              <Select
                value={reason}
                onValueChange={(v) => {
                  setReason(v);
                  clear("reason");
                }}
              >
                <SelectTrigger
                  id="adj-pts-reason"
                  className={cn("h-10", errors.reason && "border-destructive")}
                  aria-invalid={Boolean(errors.reason)}
                >
                  <SelectValue placeholder="Select a reason" />
                </SelectTrigger>
                <SelectContent>
                  {ADJUST_REASONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <FormField
            id="adj-pts-note"
            label="Note"
            required
            error={errors.note}
            hint="Shown in the member's points history."
          >
            <Textarea
              id="adj-pts-note"
              rows={2}
              maxLength={200}
              value={note}
              aria-invalid={Boolean(errors.note)}
              className={cn(errors.note && "border-destructive")}
              onChange={(e) => {
                setNote(e.target.value);
                clear("note");
              }}
            />
          </FormField>
          {member ? (
            <dl
              className="space-y-1.5 rounded-lg border border-border bg-surface/60 px-3 py-2.5 text-sm"
              aria-live="polite"
            >
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Balance now</dt>
                <dd className="tabular font-medium">{pts(member.balance)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">After adjustment</dt>
                <dd
                  className={cn(
                    "tabular font-semibold",
                    member.balance + (signed || 0) < 0 && "text-destructive",
                  )}
                >
                  {pts(member.balance + (signed || 0))}
                </dd>
              </div>
            </dl>
          ) : null}
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            Added points count towards the member's tier; removed points don't lower it.
          </p>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {direction === "add" ? "Add points" : "Remove points"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
