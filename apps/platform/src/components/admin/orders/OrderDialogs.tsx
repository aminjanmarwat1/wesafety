import { useEffect, useState } from "react";
import { AlertCircle, Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { ApiPayment, ApiPaymentMethod, RecordPaymentPayload } from "@/api/payments";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { orderErrorMessage, useOrderMutations, useOrderOptions } from "@/hooks/useAdminOrders";
import { useCan } from "@/hooks/useCan";
import { formatCurrency } from "@/lib/format";
import { getSuperAdminSession } from "@/lib/superAdminAuth";
import { cn } from "@/lib/utils";
import { ChoiceChips } from "../common/FormBits";
import {
  CANCEL_REASONS,
  METHOD_LABEL,
  PAYMENT_METHODS,
  REFUND_REASONS,
  REJECT_REASONS,
} from "./orderMeta";
import type { Order } from "./orderTypes";

function InlineError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-destructive">
      <AlertCircle className="size-3.5 shrink-0" />
      {message}
    </p>
  );
}

function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm font-medium text-destructive"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      {message}
    </div>
  );
}

/** Today's local date (not UTC — in Pakistan UTC is still on yesterday until 05:00). */
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Refund (part of) an order. The API checks the refundable amount, permission and the Admin limit. */
export function RefundDialog({
  order,
  hasEnrollments = false,
  onClose,
}: {
  order: Order | null;
  hasEnrollments?: boolean;
  onClose: () => void;
}) {
  const { refund } = useOrderMutations();
  const options = useOrderOptions(order !== null);
  const can = useCan();
  const refundable = order?.refundable ?? 0;
  const [type, setType] = useState<"full" | "partial">("full");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [cancelEnrollments, setCancelEnrollments] = useState(true);
  const [errors, setErrors] = useState<{
    amount?: string | undefined;
    reason?: string | undefined;
    form?: string | undefined;
  }>({});
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  // Fresh form each time the dialog opens for an order.
  if ((order?.id ?? null) !== openedFor) {
    setOpenedFor(order?.id ?? null);
    setType("full");
    setAmount("");
    setReason("");
    setNote("");
    setCancelEnrollments(true);
    setErrors({});
  }

  const value = type === "full" ? refundable : Number(amount);
  const limit = options.data?.adminRefundLimit ?? 50_000;
  // Super Admins have no limit; everyone else needs one for bigger refunds.
  const overLimit = !getSuperAdminSession() && value > limit;
  const fullRefund = type === "full" || value >= refundable;

  async function submit() {
    if (!order) return;
    const next: typeof errors = {};
    if (type === "partial" && (!amount.trim() || !(value > 0) || value > refundable)) {
      next.amount = `Enter an amount between PKR 1 and ${formatCurrency(refundable)}.`;
    }
    if (!reason) next.reason = "Choose a reason.";
    setErrors(next);
    if (Object.keys(next).length || overLimit) return;

    setBusy(true);
    try {
      await refund(order.id, {
        amount: value,
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
        cancelEnrollments: fullRefund && hasEnrollments && cancelEnrollments,
      });
      toast.success(`${formatCurrency(value)} refunded to ${order.studentName}.`, {
        description: order.id,
      });
      onClose();
    } catch (error) {
      setErrors({ form: orderErrorMessage(error, "Couldn't process the refund.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={order !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Refund {order?.id}</DialogTitle>
          <DialogDescription>
            {order?.studentName} · {order?.courseTitle}
            {order && order.itemCount > 1 ? ` +${order.itemCount - 1} more` : ""}. Up to{" "}
            {formatCurrency(refundable)} can be refunded.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormError message={errors.form} />
          <ChoiceChips<"full" | "partial">
            id="refund-type"
            label="Refund type"
            value={type}
            onChange={(v) => {
              setType(v);
              setErrors({});
            }}
            options={[
              { value: "full", label: "Full refund", description: formatCurrency(refundable) },
              { value: "partial", label: "Partial refund", description: "Choose an amount" },
            ]}
          />
          {type === "partial" ? (
            <div className="space-y-1.5">
              <Label htmlFor="refund-amount">Amount (PKR)</Label>
              <Input
                id="refund-amount"
                type="number"
                inputMode="numeric"
                min={1}
                max={refundable}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setErrors((prev) => ({ ...prev, amount: undefined }));
                }}
                aria-invalid={Boolean(errors.amount)}
                className={cn("h-10", errors.amount && "border-destructive")}
              />
              <InlineError message={errors.amount} />
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="refund-reason">Reason</Label>
            <Select
              value={reason}
              onValueChange={(v) => {
                if (!v) return;
                setReason(v);
                setErrors((prev) => ({ ...prev, reason: undefined }));
              }}
            >
              <SelectTrigger
                id="refund-reason"
                className={cn("h-10", errors.reason && "border-destructive")}
                aria-invalid={Boolean(errors.reason)}
              >
                <SelectValue placeholder="Why is this being refunded?" />
              </SelectTrigger>
              <SelectContent>
                {REFUND_REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <InlineError message={errors.reason} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="refund-note">Internal note</Label>
            <Textarea
              id="refund-note"
              rows={2}
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional — visible to staff only"
            />
          </div>
          {fullRefund && hasEnrollments && can("enrollments.cancel") ? (
            <label
              htmlFor="refund-cancel"
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 hover:bg-surface"
            >
              <Checkbox
                id="refund-cancel"
                checked={cancelEnrollments}
                onCheckedChange={(v) => setCancelEnrollments(v === true)}
                className="mt-0.5"
              />
              <span>
                <span className="block text-sm font-medium">Cancel the linked enrollments</span>
                <span className="block text-xs text-muted-foreground">
                  Removes {order?.studentName}'s access to the course once the order is fully
                  refunded.
                </span>
              </span>
            </label>
          ) : null}
          {overLimit ? (
            <p className="flex items-start gap-2 rounded-md border border-info/20 bg-info-soft px-3 py-2.5 text-xs text-info">
              <Info className="mt-px size-4 shrink-0" />
              Refunds over {formatCurrency(limit)} need a Super Admin. Ask one to process it, or
              refund a smaller amount.
            </p>
          ) : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={busy || overLimit}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {busy
              ? "Processing refund…"
              : `Refund ${value > 0 ? formatCurrency(value) : ""}`.trim()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Cancel an unpaid order. Pending payments on it are cancelled too; enrollments aren't touched. */
export function CancelDialog({ order, onClose }: { order: Order | null; onClose: () => void }) {
  const { cancel } = useOrderMutations();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if ((order?.id ?? null) !== openedFor) {
    setOpenedFor(order?.id ?? null);
    setReason("");
    setError(null);
  }

  async function submit() {
    if (!order) return;
    if (!reason) {
      setError("Choose a reason.");
      return;
    }
    setBusy(true);
    try {
      await cancel(order.id, reason);
      toast.success(`${order.id} cancelled.`);
      onClose();
    } catch (err) {
      setError(orderErrorMessage(err, "Couldn't cancel the order."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={order !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel {order?.id}?</DialogTitle>
          <DialogDescription>
            No payment has been received for this order. Any payment still awaiting verification is
            cancelled too. Linked enrollments aren't changed.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="cancel-reason">Reason</Label>
          <Select
            value={reason}
            onValueChange={(v) => {
              if (!v) return;
              setReason(v);
              setError(null);
            }}
          >
            <SelectTrigger
              id="cancel-reason"
              className={cn("h-10", error && "border-destructive")}
              aria-invalid={Boolean(error)}
            >
              <SelectValue placeholder="Select a reason" />
            </SelectTrigger>
            <SelectContent>
              {CANCEL_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <InlineError message={error} />
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Keep order
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Cancel order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type PaymentErrors = Partial<
  Record<"amount" | "method" | "reference" | "paidAt" | "notes" | "form", string | undefined>
>;

/** Record a payment against an order (paid, awaiting verification, or failed). */
export function RecordPaymentDialog({
  order,
  onClose,
}: {
  order: Order | null;
  onClose: () => void;
}) {
  const { addPayment } = useOrderMutations();
  const maxPay = order ? Math.max(0, order.amountDue - order.pendingAmount) : 0;
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<ApiPaymentMethod>("bank_transfer");
  const [status, setStatus] = useState<NonNullable<RecordPaymentPayload["status"]>>("paid");
  const [reference, setReference] = useState("");
  const [paidAt, setPaidAt] = useState(todayIso());
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<PaymentErrors>({});
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if ((order?.id ?? null) !== openedFor) {
    setOpenedFor(order?.id ?? null);
    setAmount(order ? String(Math.max(0, order.amountDue - order.pendingAmount)) : "");
    setMethod(order?.paymentMethod ?? "bank_transfer");
    setStatus("paid");
    setReference("");
    setPaidAt(todayIso());
    setNotes("");
    setErrors({});
  }

  async function submit() {
    if (!order) return;
    const value = Number(amount);
    const next: PaymentErrors = {};
    if (!(value > 0)) next.amount = "Enter an amount above 0.";
    else if (value > maxPay && status !== "failed")
      next.amount = `The most that can be paid is ${formatCurrency(maxPay)}.`;
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await addPayment(order.id, {
        amount: value,
        method,
        status,
        ...(reference.trim() ? { reference: reference.trim() } : {}),
        ...(status === "paid" && paidAt ? { paidAt } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      toast.success(
        status === "pending"
          ? `Payment of ${formatCurrency(value)} recorded — awaiting verification.`
          : status === "failed"
            ? "Failed payment recorded."
            : `Payment of ${formatCurrency(value)} recorded.`,
        { description: order.id },
      );
      onClose();
    } catch (error) {
      if (
        error instanceof Error &&
        "errors" in error &&
        error.errors &&
        typeof error.errors === "object"
      ) {
        setErrors({ ...(error.errors as PaymentErrors) });
      } else {
        setErrors({ form: orderErrorMessage(error, "Couldn't record the payment.") });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={order !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record payment · {order?.id}</DialogTitle>
          <DialogDescription>
            {formatCurrency(order?.amountDue ?? 0)} due
            {order && order.pendingAmount > 0
              ? ` · ${formatCurrency(order.pendingAmount)} awaiting verification`
              : ""}
            . Don't record card numbers — only the transaction reference.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormError message={errors.form} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pay-amount">Amount (PKR)</Label>
              <Input
                id="pay-amount"
                type="number"
                inputMode="decimal"
                min={1}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setErrors((p) => ({ ...p, amount: undefined }));
                }}
                aria-invalid={Boolean(errors.amount)}
                className={cn("h-10", errors.amount && "border-destructive")}
              />
              <InlineError message={errors.amount} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-method">Method</Label>
              <Select value={method} onValueChange={(v) => v && setMethod(v as ApiPaymentMethod)}>
                <SelectTrigger id="pay-method" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {METHOD_LABEL[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <ChoiceChips<NonNullable<RecordPaymentPayload["status"]>>
            id="pay-status"
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "paid", label: "Received", description: "Money is in" },
              {
                value: "pending",
                label: "Awaiting verification",
                description: "e.g. deposit slip",
              },
              { value: "failed", label: "Failed", description: "Keep a record" },
            ]}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pay-reference">Transaction reference</Label>
              <Input
                id="pay-reference"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Optional — generated if empty"
                aria-invalid={Boolean(errors.reference)}
                className={cn("h-10", errors.reference && "border-destructive")}
              />
              <InlineError message={errors.reference} />
            </div>
            {status === "paid" ? (
              <div className="space-y-1.5">
                <Label htmlFor="pay-date">Payment date</Label>
                <Input
                  id="pay-date"
                  type="date"
                  max={todayIso()}
                  value={paidAt}
                  onChange={(e) => setPaidAt(e.target.value)}
                  className="h-10"
                />
                <InlineError message={errors.paidAt} />
              </div>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pay-notes">Notes</Label>
            <Textarea
              id="pay-notes"
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <InlineError message={errors.notes} />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {busy ? "Recording payment…" : "Record payment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Reject (fail) a payment that was awaiting verification. */
export function RejectPaymentDialog({
  payment,
  orderId,
  onClose,
}: {
  payment: Pick<ApiPayment, "id" | "amount"> | null;
  orderId: string;
  onClose: () => void;
}) {
  const { failPayment } = useOrderMutations();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (payment) {
      setReason("");
      setError(null);
    }
  }, [payment]);

  async function submit() {
    if (!payment) return;
    if (!reason) {
      setError("Choose a reason.");
      return;
    }
    setBusy(true);
    try {
      await failPayment(payment.id, reason);
      toast.success(`Payment ${payment.id} rejected.`, { description: orderId });
      onClose();
    } catch (err) {
      setError(orderErrorMessage(err, "Couldn't reject the payment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={payment !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reject payment {payment?.id}?</DialogTitle>
          <DialogDescription>
            {formatCurrency(payment?.amount ?? 0)} won't count towards {orderId}. The record is
            kept.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="reject-reason">Reason</Label>
          <Select value={reason} onValueChange={(v) => v && (setReason(v), setError(null))}>
            <SelectTrigger id="reject-reason" className={cn("h-10", error && "border-destructive")}>
              <SelectValue placeholder="Select a reason" />
            </SelectTrigger>
            <SelectContent>
              {REJECT_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <InlineError message={error} />
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Keep
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Reject payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
