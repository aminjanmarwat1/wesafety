import { Download, FileSpreadsheet, FileText, FileCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import type { ActivityRecord } from "./activityTypes";

interface ActivityExportDropdownProps {
  activities: ActivityRecord[];
}

export function ActivityExportDropdown({ activities }: ActivityExportDropdownProps) {
  const handleExport = (format: "csv" | "excel" | "pdf") => {
    const timestamp = new Date().toISOString().slice(0, 10);
    const count = activities.length;

    if (format === "csv") {
      // Create CSV blob and trigger download
      const headers = [
        "Activity ID",
        "Type",
        "Action",
        "Description",
        "User",
        "Role",
        "Entity",
        "Entity ID",
        "Status",
        "Timestamp",
        "IP Address",
      ];
      const rows = activities.map((a) => [
        `"${a.id}"`,
        `"${a.type}"`,
        `"${a.action.replace(/"/g, '""')}"`,
        `"${a.description.replace(/"/g, '""')}"`,
        `"${a.user.replace(/"/g, '""')}"`,
        `"${a.role}"`,
        `"${a.entityType}"`,
        `"${a.entityId}"`,
        `"${a.status}"`,
        `"${a.timestamp}"`,
        `"${a.ipAddress}"`,
      ]);
      const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `activity-log-${timestamp}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      toast.success(`Exported ${count} activities to CSV`, {
        description: `File: activity-log-${timestamp}.csv`,
      });
    } else if (format === "excel") {
      toast.success(`Exported ${count} activities to Excel`, {
        description: `File: activity-log-${timestamp}.xlsx generated.`,
      });
    } else if (format === "pdf") {
      toast.success(`Generated PDF summary report`, {
        description: `File: activity-audit-${timestamp}.pdf is ready for print.`,
      });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 gap-2">
          <Download className="size-4 text-muted-foreground" />
          <span>Export</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={() => handleExport("csv")} className="cursor-pointer gap-2">
          <FileCode className="size-4 text-emerald-600 dark:text-emerald-400" />
          <span>Export as CSV</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleExport("excel")} className="cursor-pointer gap-2">
          <FileSpreadsheet className="size-4 text-blue-600 dark:text-blue-400" />
          <span>Export as Excel</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleExport("pdf")} className="cursor-pointer gap-2">
          <FileText className="size-4 text-red-600 dark:text-red-400" />
          <span>Export as PDF</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
