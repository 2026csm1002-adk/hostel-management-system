import type { ReactNode } from "react";

// Small shared pieces of the Admin page.

export const inputClass =
  "w-full rounded-[3px] border border-line-strong bg-white px-[11px] py-[9px] disabled:bg-paper disabled:text-ink-soft";
export const primaryButton =
  "rounded-[3px] bg-ink px-4 py-[9px] text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50";
export const secondaryButton =
  "rounded-[3px] border border-line-strong bg-white px-3 py-[7px] text-[12.5px] font-semibold hover:border-ink disabled:opacity-50";
export const dangerButton =
  "rounded-[3px] border border-brick/40 bg-white px-3 py-[7px] text-[12.5px] font-semibold text-brick hover:border-brick disabled:opacity-50";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12.5px] font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-soft">{hint}</span>}
    </label>
  );
}

export function Notice({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <p role={ok ? "status" : "alert"} className={`text-sm ${ok ? "text-green" : "text-brick"}`}>
      {children}
    </p>
  );
}

export type PersonDraft = { fullName: string; email: string };

/** Name + email inputs. Used for warden, caretaker and supervisor. */
export function PersonFields({
  value,
  onChange,
  namePlaceholder = "Full name",
}: {
  value: PersonDraft;
  onChange: (v: PersonDraft) => void;
  namePlaceholder?: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Full name">
        <input
          className={inputClass}
          value={value.fullName}
          placeholder={namePlaceholder}
          onChange={(e) => onChange({ ...value, fullName: e.target.value })}
        />
      </Field>
      <Field label="Institute email">
        <input
          className={inputClass}
          type="email"
          value={value.email}
          placeholder="name@institute.ac.in"
          onChange={(e) => onChange({ ...value, email: e.target.value })}
        />
      </Field>
    </div>
  );
}

/** null when both boxes are empty (nobody), otherwise the person to save. */
export function personPayload(p: PersonDraft): PersonDraft | null {
  return !p.fullName.trim() && !p.email.trim() ? null : { fullName: p.fullName, email: p.email };
}
