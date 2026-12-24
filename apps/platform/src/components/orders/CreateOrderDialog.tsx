import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Check, ChevronsUpDown, Loader2, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { ordersApi, type ApiOrderSource, type OrderDetail, type StudentOption } from "@/api/orders";
import type { ApiPaymentMethod } from "@/api/payments";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useOrderMutations, useOrderOptions } from "@/hooks/useAdminOrders";
import { useCan } from "@/hooks/useCan";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Line {
  key: number;
  courseId: string;
  quantity: string;
  unitPrice: string;
  discount: string;
}
type Errors = Record<string, string | undefined>;
let nextKey = 1;
const newLine = (): Line => ({ key: nextKey++, courseId: "", quantity: "1", unitPrice: "", discount: "" });

function FieldMessage({ message }: { message: string | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-destructive">
      <AlertCircle className="size-3.5 shrink-0" />
      {message}
    </p>
  );
}

/**
 * Create an order for an existing student: one or more courses, payment method, source and an
 * optional first payment. Affiliate attribution is never picked here: the server attaches the
 * learner's live referral (shown read-only) when the order is created. Prices come from the course (the backend snapshots them); only users
 * with orders.override_price can change a price or give a discount. Totals shown here are a
 * preview — the API calculates the real ones.
 */
export function CreateOrderDialog({
  open,
  onOpenChange,
  onCreated,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "View" action on the success toast. */
  onCreated?: (detail: OrderDetail) => void;
  /** Always called after the order is saved. */
  onSaved?: (detail: OrderDetail) => void;
}) {
  const can = useCan();
  const options = useOrderOptions(open);
  const { create } = useOrderMutations();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const students = useQuery({
    queryKey: ["admin-orders", "student-options", debounced],
    queryFn: () => ordersApi.studentOptions(debounced),
    enabled: open,
    staleTime: 15_000,
  });
  const [student, setStudent] = useState<StudentOption | null>(null);
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [method, setMethod] = useState<ApiPaymentMethod>("bank_transfer");
  const [source, setSource] = useState<ApiOrderSource>("admin");
  const [coupon, setCoupon] = useState("");
  const [notes, setNotes] = useState("");
  const [takePayment, setTakePayment] = useState(false);
  const [payStatus, setPayStatus] = useState<"paid" | "pending">("paid");
  const [payRef, setPayRef] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setStudent(null);
      setQuery("");
      setLines([newLine()]);
      setMethod("bank_transfer");
      setSource("admin");
      setCoupon("");
      setNotes("");
      setTakePayment(false);
      setPayStatus("paid");
      setPayRef("");
      setErrors({});
    }
  }

  const override = options.data?.canOverridePrice === true;
  const courses = (options.data?.courses ?? []).filter((c) => c.status === "active");
  const rate = options.data?.taxRate ?? 0;
  const priced = lines.map((l) => {
    const course = courses.find((c) => String(c.id) === l.courseId);
    const qty = Math.max(1, Math.floor(Number(l.quantity) || 1));
    const unit = override && l.unitPrice.trim() !== "" ? Number(l.unitPrice) || 0 : (course?.effectivePrice ?? 0);
    const discount = override ? Number(l.discount) || 0 : 0;
    const line = unit * qty;
    const tax = Math.round(((line - discount) * rate) / 100 * 100) / 100;
    return { course, qty, unit, discount, line, tax, total: line - discount + tax };
  });
  const subtotal = priced.reduce((s, p) => s + p.line, 0);
  const discountTotal = priced.reduce((s, p) => s + p.discount, 0);
  const taxTotal = priced.reduce((s, p) => s + p.tax, 0);
  const total = priced.reduce((s, p) => s + p.total, 0);
  const attribution = student?.attribution ?? null;
  // "Affiliate" only comes from a learner's referral.
  const sources = (options.data?.sources ?? []).filter((s) => s.id !== "affiliate" || attribution);

  function patch(key: number, change: Partial<Line>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...change } : l)));
    setErrors((prev) => ({ ...prev, form: undefined }));
  }

  async function submit() {
    const next: Errors = {};
    if (!student) next["studentId"] = "Select a student.";
    lines.forEach((l, i) => {
      if (!l.courseId) next[`items.${i}.courseId`] = "Choose a course.";
    });
    const ids = lines.map((l) => l.courseId).filter(Boolean);
    if (new Set(ids).size !== ids.length) next["form"] = "Each course can only appear once — change its quantity instead.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    try {
      const detail = await create({
        studentId: student!.id,
        items: lines.map((l) => ({
          courseId: Number(l.courseId),
          quantity: Math.max(1, Math.floor(Number(l.quantity) || 1)),
          ...(override && l.unitPrice.trim() !== "" ? { unitPrice: Number(l.unitPrice) } : {}),
          ...(override && Number(l.discount) > 0 ? { discount: Number(l.discount) } : {}),
        })),
        paymentMethod: method,
        source: attribution ? "affiliate" : source,
        ...(coupon.trim() ? { couponCode: coupon.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(takePayment && can("payments.create")
          ? { payment: { amount: total, method, status: payStatus, ...(payRef.trim() ? { reference: payRef.trim() } : {}) } }
          : {}),
      });
      toast.success(`Order ${detail.order.id} created for ${detail.customer.name}.`, {
        description: `${formatCurrency(detail.order.total)} · ${detail.order.status === "confirmed" ? "paid" : "awaiting payment"}`,
        ...(onCreated ? { action: { label: "View", onClick: () => onCreated(detail) } } : {}),
      });
      onSaved?.(detail);
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError && error.errors && Object.keys(error.errors).length) {
        setErrors({ ...error.errors, form: Object.values(error.errors)[0] });
      } else {
        setErrors({ form: error instanceof Error ? error.message : "Couldn't create the order." });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-xl sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
              <ShoppingCart className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">Create Course Order</DialogTitle>
              <DialogDescription className="text-xs">
                Prices come from the course and are fixed on the order once it's created.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          {errors["form"] ? (
            <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm font-medium text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {errors["form"]}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="co-student">
              Student <span className="text-destructive">*</span>
            </Label>
            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverTrigger asChild>
                <button
                  id="co-student"
                  type="button"
                  role="combobox"
                  aria-expanded={pickerOpen}
                  aria-invalid={Boolean(errors["studentId"])}
                  className={cn(
                    "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-left text-sm shadow-xs outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    errors["studentId"] && "border-destructive",
                  )}
                >
                  {student ? (
                    <span className="min-w-0 truncate">
                      {student.name} <span className="text-muted-foreground">· {student.id}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Search by name, learner no. or email</span>
                  )}
                  <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
                <Command shouldFilter={false}>
                  <CommandInput placeholder="Type a name, ID or email…" value={query} onValueChange={setQuery} />
                  <CommandList className="max-h-64">
                    <CommandEmpty>{students.isFetching ? "Searching…" : "No students found."}</CommandEmpty>
                    <CommandGroup>
                      {(students.data ?? []).map((s) => (
                        <CommandItem
                          key={s.id}
                          value={s.id}
                          onSelect={() => {
                            setStudent(s);
                            setErrors((p) => ({ ...p, studentId: undefined }));
                            setPickerOpen(false);
                          }}
                        >
                          <Check className={cn("size-4", s.id === student?.id ? "opacity-100" : "opacity-0")} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{s.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {s.id} · {s.email}
                              {s.attribution ? ` · referred by ${s.attribution.affiliate.name}` : ""}
                            </span>
                          </span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            <FieldMessage message={errors["studentId"]} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>
                Courses <span className="text-destructive">*</span>
              </Label>
              {!override ? (
                <span className="text-[11px] text-muted-foreground">Course prices apply</span>
              ) : null}
            </div>
            {lines.map((l, i) => {
              const p = priced[i]!;
              return (
                <div key={l.key} className="rounded-lg border border-border p-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_80px_120px_auto] sm:items-end">
                    <div className="space-y-1">
                      <Label htmlFor={`co-course-${i}`} className="text-xs">
                        Course
                      </Label>
                      <Select value={l.courseId} onValueChange={(v) => v && patch(l.key, { courseId: v, unitPrice: "" })}>
                        <SelectTrigger id={`co-course-${i}`} className={cn("h-9", errors[`items.${i}.courseId`] && "border-destructive")}>
                          <SelectValue placeholder={options.loading ? "Loading…" : "Select an active course"} />
                        </SelectTrigger>
                        <SelectContent>
                          {courses.map((c) => (
                            <SelectItem key={c.id} value={String(c.id)}>
                              {c.title} · {formatCurrency(c.effectivePrice, { compact: true })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`co-qty-${i}`} className="text-xs">
                        Qty
                      </Label>
                      <Input
                        id={`co-qty-${i}`}
                        type="number"
                        min={1}
                        max={100}
                        value={l.quantity}
                        onChange={(e) => patch(l.key, { quantity: e.target.value })}
                        className="h-9"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`co-price-${i}`} className="text-xs">
                        Unit price
                      </Label>
                      <Input
                        id={`co-price-${i}`}
                        type="number"
                        min={0}
                        value={override ? l.unitPrice : ""}
                        placeholder={p.course ? String(p.course.effectivePrice) : "—"}
                        onChange={(e) => patch(l.key, { unitPrice: e.target.value })}
                        disabled={!override}
                        title={override ? undefined : "Prices come from the course"}
                        className="h-9"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-9 text-muted-foreground"
                      onClick={() => setLines((prev) => (prev.length > 1 ? prev.filter((x) => x.key !== l.key) : prev))}
                      disabled={lines.length === 1}
                      aria-label={`Remove item ${i + 1}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                  {override ? (
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center">
                      <Input
                        id={`co-discount-${i}`}
                        type="number"
                        min={0}
                        value={l.discount}
                        onChange={(e) => patch(l.key, { discount: e.target.value })}
                        placeholder="Discount"
                        aria-label={`Discount for item ${i + 1}`}
                        className="h-9"
                      />
                      <span className="text-right text-xs text-muted-foreground">Line total {formatCurrency(p.total)}</span>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-right text-xs text-muted-foreground">Line total {formatCurrency(p.total)}</p>
                  )}
                  <FieldMessage message={errors[`items.${i}.courseId`] ?? errors[`items.${i}.unitPrice`] ?? errors[`items.${i}.discount`] ?? errors[`items.${i}.quantity`]} />
                </div>
              );
            })}
            <Button type="button" variant="outline" size="sm" onClick={() => setLines((prev) => [...prev, newLine()])} disabled={lines.length >= 20}>
              <Plus className="size-4" />
              Add course
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="co-method" className="text-xs">
                Payment method
              </Label>
              <Select value={method} onValueChange={(v) => v && setMethod(v as ApiPaymentMethod)}>
                <SelectTrigger id="co-method" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(options.data?.methods ?? []).map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-source" className="text-xs">
                Source
              </Label>
              <Select value={attribution ? "affiliate" : source === "affiliate" ? "admin" : source} onValueChange={(v) => v && setSource(v as ApiOrderSource)} disabled={Boolean(attribution)}>
                <SelectTrigger id="co-source" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sources.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-affiliate" className="text-xs">
                Attributed affiliate
              </Label>
              <div
                id="co-affiliate"
                aria-live="polite"
                title="Set automatically from the learner's referral"
                className="flex h-9 items-center truncate rounded-md border border-input bg-muted/40 px-3 text-sm"
              >
                {attribution ? (
                  <span className="truncate">
                    {attribution.affiliate.name} <span className="text-muted-foreground">· {attribution.referralId}</span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">{student ? "None (direct sale)" : "From the learner's referral"}</span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
            <div className="space-y-1.5">
              <Label htmlFor="co-coupon" className="text-xs">
                Discount code
              </Label>
              <Input id="co-coupon" value={coupon} onChange={(e) => setCoupon(e.target.value)} placeholder="Optional" className="h-9" />
              <FieldMessage message={errors["couponCode"]} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-notes" className="text-xs">
                Notes
              </Label>
              <Textarea id="co-notes" rows={1} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-9" />
            </div>
          </div>

          {can("payments.create") ? (
            <div className="rounded-lg border border-border p-3">
              <label htmlFor="co-pay" className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <Checkbox id="co-pay" checked={takePayment} onCheckedChange={(v) => setTakePayment(v === true)} />
                Record a payment of {formatCurrency(total)} now
              </label>
              {takePayment ? (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Select value={payStatus} onValueChange={(v) => v && setPayStatus(v as "paid" | "pending")}>
                    <SelectTrigger className="h-9" aria-label="Payment status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="paid">Received</SelectItem>
                      <SelectItem value="pending">Awaiting verification</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Transaction reference (optional)" aria-label="Transaction reference" className="h-9" />
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-1 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{formatCurrency(subtotal)}</span></div>
            {discountTotal > 0 ? (
              <div className="flex justify-between"><span className="text-muted-foreground">Discount</span><span className="text-success">−{formatCurrency(discountTotal)}</span></div>
            ) : null}
            {taxTotal > 0 ? (
              <div className="flex justify-between"><span className="text-muted-foreground">Tax ({rate}%)</span><span>{formatCurrency(taxTotal)}</span></div>
            ) : null}
            <div className="flex justify-between border-t border-border/60 pt-1 text-sm font-semibold"><span>Total</span><span>{formatCurrency(total)}</span></div>
            <p className="pt-1 text-[11px] text-muted-foreground">Preview — the server calculates the final amounts.</p>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {busy ? "Creating order…" : "Create order"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
