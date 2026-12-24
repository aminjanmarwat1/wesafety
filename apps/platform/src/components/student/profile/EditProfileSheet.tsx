import { useState, type FormEvent } from "react";
import { Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, errorMessage } from "@/api/client";
import { GENDERS, type Gender, type ProfileEditable, type StudentProfile } from "@/api/learner";
import { useProfileActions } from "@/hooks/useStudentPortal";
import { cn } from "@/lib/utils";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { COUNTRIES, validateProfile, type ProfileErrors } from "./profileMeta";

const FIELD_ORDER: (keyof ProfileEditable)[] = [
  "phone",
  "dateOfBirth",
  "gender",
  "country",
  "city",
  "address",
];
const fid = (k: keyof ProfileEditable) => `profile-${k}`;

function Locked({
  id,
  label,
  value,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <FormField id={id} label={label} hint={hint} error={undefined}>
      <div className="relative">
        <Input id={id} value={value} readOnly disabled className="h-10 pr-9" />
        <Lock className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      </div>
    </FormField>
  );
}

/** Remount (key) each time it opens so the form starts from the saved profile. */
export function EditProfileSheet({
  profile,
  open,
  onOpenChange,
}: {
  profile: StudentProfile;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { update } = useProfileActions();
  const [form, setForm] = useState<ProfileEditable>({
    phone: profile.phone,
    dateOfBirth: profile.dateOfBirth,
    gender: profile.gender,
    country: profile.country,
    city: profile.city,
    address: profile.address,
  });
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [tried, setTried] = useState(false);

  const set = <K extends keyof ProfileEditable>(k: K, v: ProfileEditable[K]) => {
    const next = { ...form, [k]: v };
    setForm(next);
    if (tried) setErrors(validateProfile(next));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    const found = validateProfile(form);
    setErrors(found);
    const first = FIELD_ORDER.find((k) => found[k]);
    if (first) {
      focusById(fid(first));
      return;
    }
    try {
      await update.mutateAsync(form);
      toast.success("Profile updated", { description: "Your details have been saved." });
      onOpenChange(false);
    } catch (err) {
      // The server's field errors (same rules) land under the fields.
      if (err instanceof ApiError && Object.keys(err.errors).length) {
        setErrors(err.errors as ProfileErrors);
        const firstServer = FIELD_ORDER.find((k) => err.errors[k]);
        if (firstServer) focusById(fid(firstServer));
      }
      toast.error(errorMessage(err, "We couldn't save your profile."));
    }
  }

  const today = new Date().toISOString().slice(0, 10);

  return (
    <Sheet open={open} onOpenChange={(o) => !update.isPending && onOpenChange(o)}>
      <SheetContent className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border px-6 py-5 text-left">
          <SheetTitle>Edit profile</SheetTitle>
          <SheetDescription>Keep your contact details and address up to date.</SheetDescription>
        </SheetHeader>
        <form onSubmit={(e) => void submit(e)} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            <fieldset className="space-y-4">
              <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                Personal information
              </legend>
              <Locked
                id="profile-name"
                label="Full name"
                value={profile.name}
                hint="Your name appears on your certificates. Contact support to change it."
              />
              <Locked
                id="profile-email"
                label="Email"
                value={profile.email}
                hint="Contact support to change your sign-in email."
              />
              <FormField id={fid("phone")} label="Phone" required error={errors.phone}>
                <Input
                  {...inputA11y(fid("phone"), errors.phone)}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  placeholder="+92 300 1234567"
                />
              </FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id={fid("dateOfBirth")}
                  label="Date of birth"
                  required
                  error={errors.dateOfBirth}
                >
                  <Input
                    {...inputA11y(fid("dateOfBirth"), errors.dateOfBirth)}
                    type="date"
                    max={today}
                    value={form.dateOfBirth}
                    onChange={(e) => set("dateOfBirth", e.target.value)}
                  />
                </FormField>
                <FormField id={fid("gender")} label="Gender" required error={errors.gender}>
                  <Select value={form.gender} onValueChange={(v) => set("gender", v as Gender)}>
                    <SelectTrigger
                      id={fid("gender")}
                      className={cn("h-10", errors.gender && "border-destructive")}
                      aria-invalid={Boolean(errors.gender)}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GENDERS.map((g) => (
                        <SelectItem key={g} value={g}>
                          {g}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              </div>
            </fieldset>

            <fieldset className="space-y-4">
              <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                Address
              </legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id={fid("country")} label="Country" required error={errors.country}>
                  <Select value={form.country} onValueChange={(v) => set("country", v)}>
                    <SelectTrigger id={fid("country")} className="h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COUNTRIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField id={fid("city")} label="City" required error={errors.city}>
                  <Input
                    {...inputA11y(fid("city"), errors.city)}
                    autoComplete="address-level2"
                    value={form.city}
                    onChange={(e) => set("city", e.target.value)}
                  />
                </FormField>
              </div>
              <FormField id={fid("address")} label="Address" required error={errors.address}>
                <Textarea
                  id={fid("address")}
                  aria-invalid={Boolean(errors.address)}
                  aria-describedby={errors.address ? `${fid("address")}-error` : undefined}
                  autoComplete="street-address"
                  rows={3}
                  value={form.address}
                  onChange={(e) => set("address", e.target.value)}
                  className={cn("resize-none", errors.address && "border-destructive")}
                />
              </FormField>
            </fieldset>
          </div>
          <SheetFooter className="flex-row justify-end gap-2 border-t border-border px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={update.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {update.isPending ? "Saving..." : "Save changes"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
