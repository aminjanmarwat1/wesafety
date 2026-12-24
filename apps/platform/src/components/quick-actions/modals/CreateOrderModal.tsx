import { useNavigate } from "@tanstack/react-router";
import { CreateOrderDialog } from "@/components/orders/CreateOrderDialog";
import { formatCurrency } from "@/lib/format";

interface CreateOrderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (details: string) => void;
}

/** Dashboard quick action — the same real Create order dialog as the Orders page. */
export function CreateOrderModal({ open, onOpenChange, onSuccess }: CreateOrderModalProps) {
  const navigate = useNavigate();
  return (
    <CreateOrderDialog
      open={open}
      onOpenChange={onOpenChange}
      onSaved={(detail) => onSuccess?.(`${detail.order.id} (${formatCurrency(detail.order.total)})`)}
      onCreated={() => void navigate({ to: "/orders" })}
    />
  );
}
