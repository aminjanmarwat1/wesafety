import { useRef, useState, type DragEvent } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { attachmentProblem, type HelpMeta } from "@/api/help";
import { cn } from "@/lib/utils";
import { fileSize } from "./supportMeta";

/**
 * Files for a support message, checked against the server's rules (type, size, count) before
 * sending. The server checks again — by the file's contents — when they're uploaded.
 */
export function AttachmentPicker({
  id,
  files,
  onChange,
  rules,
  disabled = false,
}: {
  id: string;
  files: File[];
  onChange: (files: File[]) => void;
  rules: HelpMeta["attachments"];
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  function add(list: File[]) {
    let next = [...files];
    let problem: string | null = null;
    for (const f of list) {
      const p = attachmentProblem(f, rules);
      if (p) problem = `${f.name}: ${p}`;
      else if (next.length >= rules.maxFiles) problem = `Attach up to ${rules.maxFiles} files.`;
      else if (!next.some((x) => x.name === f.name && x.size === f.size)) next = [...next, f];
    }
    setError(problem);
    onChange(next);
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    if (!disabled) add(Array.from(e.dataTransfer.files));
  }

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn(
          "flex flex-col items-center gap-1 rounded-lg border border-dashed border-border px-4 py-4 text-center text-xs text-muted-foreground transition-colors",
          over && "border-primary bg-primary-soft/40",
        )}
      >
        <Paperclip className="size-4" aria-hidden="true" />
        <span>
          Drag files here or{" "}
          <button
            type="button"
            id={id}
            disabled={disabled || files.length >= rules.maxFiles}
            onClick={() => input.current?.click()}
            className="font-medium text-primary hover:underline disabled:opacity-50"
          >
            choose files
          </button>
        </span>
        <span>
          Up to {rules.maxFiles} files, {fileSize(rules.maxBytes)} each ·{" "}
          {rules.extensions.map((e) => e.toUpperCase()).join(", ")}
        </span>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={rules.extensions.map((e) => `.${e}`).join(",")}
          onChange={(e) => {
            add(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {files.length ? (
        <ul className="space-y-1.5" aria-label="Files to attach">
          {files.map((f) => (
            <li
              key={`${f.name}-${f.size}`}
              className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm"
            >
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="text-xs text-muted-foreground">{fileSize(f.size)}</span>
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                disabled={disabled}
                onClick={() => onChange(files.filter((x) => x !== f))}
                className="rounded-sm text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
