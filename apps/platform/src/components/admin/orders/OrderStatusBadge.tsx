import { cn } from "@/lib/utils";
import { ORDER_STATUS_META } from "./orderMeta";
import type { Order } from "./orderTypes";

/** Order status; "Partially refunded" / "Part-paid" when the money says so. */
export function OrderStatusBadge({
  order,
}: {
  order: Pick<Order, "status" | "paymentStatus">;
}) {
  const meta = ORDER_STATUS_META[order.status];
  const label =
    order.paymentStatus === "partially_refunded" && order.status !== "refunded"
      ? "Partially refunded"
      : order.status === "pending" && order.paymentStatus === "partially_paid"
        ? "Part-paid"
        : meta.label;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium",
        meta.className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", meta.dot)} />
      {label}
    </span>
  );
}
