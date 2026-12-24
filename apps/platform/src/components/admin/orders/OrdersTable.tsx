import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  CircleCheck,
  CreditCard,
  Download,
  Eye,
  MoreHorizontal,
  Printer,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCan } from "@/hooks/useCan";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { canCancel, canComplete, canRecordPayment, canRefund } from "./orderMeta";
import type { Order, OrderListQuery } from "./orderTypes";
import { formatDay } from "../students/studentMeta";
import { OrderStatusBadge } from "./OrderStatusBadge";
import type { OrderAction } from "./useOrderActions";

type SortKey = OrderListQuery["sort"];

function SortButton({
  label,
  sortKey,
  sort,
  dir,
  onSort,
}: {
  label: string;
  sortKey: SortKey;
  sort: SortKey;
  dir: "asc" | "desc";
  onSort: (key: SortKey) => void;
}) {
  const active = sort === sortKey;
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={cn(
        "inline-flex items-center gap-1 rounded-sm uppercase outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
        active && "text-foreground",
      )}
    >
      {label}
      <Icon className={cn("size-3.5", !active && "opacity-50")} />
    </button>
  );
}

const ariaSort = (active: boolean, dir: "asc" | "desc") =>
  active ? (dir === "asc" ? "ascending" : "descending") : undefined;

export function OrdersTable({
  rows,
  sort,
  dir,
  onSort,
  onAction,
}: {
  rows: Order[];
  sort: SortKey;
  dir: "asc" | "desc";
  onSort: (key: SortKey) => void;
  onAction: (action: OrderAction, order: Order) => void;
}) {
  const can = useCan();
  const th = "whitespace-nowrap px-2 py-3 text-left font-semibold";
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[1040px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <th scope="col" aria-sort={ariaSort(sort === "id", dir)} className={cn(th, "pl-5")}>
                <SortButton label="Order ID" sortKey="id" sort={sort} dir={dir} onSort={onSort} />
              </th>
              <th scope="col" className={th}>
                Student
              </th>
              <th scope="col" className={th}>
                Course
              </th>
              <th
                scope="col"
                aria-sort={ariaSort(sort === "amount", dir)}
                className={cn(th, "text-right")}
              >
                <SortButton label="Amount" sortKey="amount" sort={sort} dir={dir} onSort={onSort} />
              </th>
              <th scope="col" className={th}>
                Payment
              </th>
              <th scope="col" className={th}>
                Affiliate
              </th>
              <th scope="col" className={th}>
                Sales agent
              </th>
              <th scope="col" className={th}>
                Status
              </th>
              <th scope="col" aria-sort={ariaSort(sort === "date", dir)} className={th}>
                <SortButton label="Date" sortKey="date" sort={sort} dir={dir} onSort={onSort} />
              </th>
              <th scope="col" className="w-12 px-2 py-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((order) => (
              <tr
                key={order.id}
                className="border-b border-border/70 last:border-0 hover:bg-surface/70"
              >
                <td className="py-3 pl-5 pr-2">
                  <Link
                    to="/admin/orders/$id"
                    params={{ id: order.id }}
                    className="whitespace-nowrap font-mono text-xs font-semibold text-foreground outline-none hover:text-primary hover:underline focus-visible:underline"
                  >
                    {order.id}
                  </Link>
                </td>
                <td className="px-2 py-3">
                  <div className="max-w-[150px]">
                    <Link
                      to="/admin/students/$id"
                      params={{ id: order.studentId }}
                      className="block truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                      title={order.studentName}
                    >
                      {order.studentName}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">{order.studentId}</p>
                  </div>
                </td>
                <td className="px-2 py-3 text-muted-foreground">
                  <div className="max-w-[170px] truncate" title={order.courseTitle ?? ""}>
                    {order.courseTitle ?? "—"}
                  </div>
                  {order.itemCount > 1 ? (
                    <p className="text-xs text-muted-foreground">+{order.itemCount - 1} more</p>
                  ) : null}
                </td>
                <td className="whitespace-nowrap px-2 py-3 text-right">
                  <p className="tabular font-medium text-foreground">
                    {formatCurrency(order.total)}
                  </p>
                  {order.amountRefunded > 0 ? (
                    <p className="tabular text-xs text-destructive">
                      −{formatCurrency(order.amountRefunded)}
                    </p>
                  ) : order.status === "pending" && order.amountPaid > 0 ? (
                    <p className="tabular text-xs text-muted-foreground">
                      {formatCurrency(order.amountDue)} due
                    </p>
                  ) : order.discount > 0 && order.couponCode ? (
                    <p className="text-xs text-muted-foreground">{order.couponCode}</p>
                  ) : null}
                </td>
                <td className="whitespace-nowrap px-2 py-3 text-muted-foreground">
                  {order.paymentMethodLabel ?? "—"}
                  {order.pendingAmount > 0 ? (
                    <p className="text-[11px] text-warning-foreground">Awaiting verification</p>
                  ) : null}
                </td>
                <td className="px-2 py-3 text-muted-foreground">
                  <div className="max-w-[120px] truncate" title={order.affiliate?.name}>
                    {order.affiliate?.name ?? "—"}
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-3 text-muted-foreground">
                  {order.salesAgent?.name ?? "—"}
                </td>
                <td className="px-2 py-3">
                  <OrderStatusBadge order={order} />
                </td>
                <td className="whitespace-nowrap px-2 py-3 text-muted-foreground">
                  {formatDay(order.placedAt)}
                </td>
                <td className="px-2 py-3 text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={`Actions for ${order.id}`}
                      >
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem asChild>
                        <Link to="/admin/orders/$id" params={{ id: order.id }}>
                          <Eye className="size-4" />
                          View
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onAction("print", order)}>
                        <Printer className="size-4" />
                        Print
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onAction("export", order)}>
                        <Download className="size-4" />
                        Export
                      </DropdownMenuItem>
                      {(can("payments.create") && canRecordPayment(order)) ||
                      (can("orders.edit") && canComplete(order)) ||
                      (can("orders.refund") && canRefund(order)) ||
                      (can("orders.cancel") && canCancel(order)) ? (
                        <DropdownMenuSeparator />
                      ) : null}
                      {can("payments.create") && canRecordPayment(order) ? (
                        <DropdownMenuItem onSelect={() => onAction("payment", order)}>
                          <CreditCard className="size-4" />
                          Record payment
                        </DropdownMenuItem>
                      ) : null}
                      {can("orders.edit") && canComplete(order) ? (
                        <DropdownMenuItem onSelect={() => onAction("complete", order)}>
                          <CircleCheck className="size-4" />
                          Mark completed
                        </DropdownMenuItem>
                      ) : null}
                      {can("orders.refund") && canRefund(order) ? (
                        <DropdownMenuItem onSelect={() => onAction("refund", order)}>
                          <RotateCcw className="size-4" />
                          Refund
                        </DropdownMenuItem>
                      ) : null}
                      {can("orders.cancel") && canCancel(order) ? (
                        <DropdownMenuItem
                          onSelect={() => onAction("cancel", order)}
                          className="text-destructive focus:text-destructive"
                        >
                          <Ban className="size-4" />
                          Cancel
                        </DropdownMenuItem>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
