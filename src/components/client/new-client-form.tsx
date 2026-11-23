"use client";

import { useMemo, useState } from "react";
import { ActionForm, Checkbox, Field, Select, SubmitButton, TextArea, useFieldError } from "./action-form";
import { inputClass, labelClass } from "../ui";
import type { ActionResult } from "@/lib/errors";

type ClientOption = { id: string; name: string; email: string; companies: string[] };

/**
 * "New client" always creates a new company, for either a new contact person or an existing
 * client (clients can have several companies and switch between them in the portal).
 */
export function NewClientForm({
  action,
  checkDuplicates,
  clients,
  defaults,
  initialClientId,
}: {
  action: (fd: FormData) => Promise<ActionResult>;
  checkDuplicates: (email: string, companyName: string) => Promise<{ email?: string; companyName?: string }>;
  clients: ClientOption[];
  defaults: { currency: string; paymentTermsDays: number };
  initialClientId?: string;
}) {
  const [mode, setMode] = useState<"new" | "existing">(initialClientId ? "existing" : "new");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState(initialClientId ?? "");
  const [dup, setDup] = useState<{ email?: string; companyName?: string }>({});
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return clients
      .filter((c) => !t || c.name.toLowerCase().includes(t) || c.email.includes(t) || c.companies.some((n) => n.toLowerCase().includes(t)))
      .slice(0, 50);
  }, [clients, q]);
  const pickedClient = clients.find((c) => c.id === picked);

  const check = async (email: string, companyName: string) => {
    try {
      setDup(await checkDuplicates(email, companyName));
    } catch {
      /* the server checks again on save */
    }
  };

  return (
    <ActionForm action={action} className="space-y-6">
      <input type="hidden" name="clientMode" value={mode} />
      <section className="rounded-lg border border-line bg-white p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Contact person</h2>
          <div role="radiogroup" aria-label="Client" className="inline-flex rounded-md border border-line p-0.5 text-sm">
            {([["new", "New client"], ["existing", "Existing client"]] as const).map(([key, label]) => (
              <button key={key} type="button" role="radio" aria-checked={mode === key} onClick={() => setMode(key)}
                className={`rounded px-3 py-1.5 font-semibold ${mode === key ? "bg-brand text-white" : "text-muted hover:text-ink"}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {mode === "existing" ? (
          <ExistingClientPicker q={q} setQ={setQ} filtered={filtered} picked={picked} setPicked={setPicked} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field name="contact.name" label="Full name" required autoComplete="off" />
            <div>
              <Field name="contact.email" label="Email" type="email" required autoComplete="off" onBlur={(e) => check(e.currentTarget.value, "")} />
              {dup.email && <p className="mt-1 text-xs font-medium text-amber-700">{dup.email}</p>}
            </div>
            <Field name="contact.phone" label="Phone" type="tel" />
            <Field name="contact.designation" label="Designation" placeholder="e.g. Marketing Manager" />
          </div>
        )}
      </section>

      <section className="rounded-lg border border-line bg-white p-4 sm:p-6">
        <h2 className="mb-1 text-base font-semibold">{mode === "existing" ? "New company for this client" : "Company"}</h2>
        <p className="mb-4 text-sm text-muted">
          {mode === "new"
            ? "The company this contact bills under."
            : pickedClient
              ? <><strong className="text-ink">{pickedClient.name}</strong> will see this company in the portal and can switch between their companies.</>
              : "Choose the client above, then enter the new company's details."}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field name="company.name" label="Company name" required onBlur={(e) => check("", e.currentTarget.value)} />
            {dup.companyName && <p className="mt-1 text-xs font-medium text-amber-700">{dup.companyName}</p>}
          </div>
          <Field name="company.billingAddress" label="Billing address" required className="sm:col-span-2" />
          <Field name="company.city" label="City" required defaultValue="Colombo" />
          <Field name="company.country" label="Country" required defaultValue="Sri Lanka" />
          <Field name="company.taxNumber" label="Registration or tax number" hint="Optional" />
          <Field name="company.billingEmails" label="Extra billing emails (CC)" hint="Separate with commas" />
          <Select name="company.currency" label="Default currency" defaultValue={defaults.currency} options={[{ value: "LKR", label: "LKR (Sri Lankan rupee)" }, { value: "USD", label: "USD (US dollar)" }]} />
          <Field name="company.paymentTermsDays" label="Payment terms (days)" type="number" min={0} max={120} defaultValue={defaults.paymentTermsDays} required />
          <TextArea name="company.notes" label="Internal notes" hint="Only admins can see these." className="sm:col-span-2" />
        </div>
      </section>

      <div className="flex flex-col gap-4 rounded-lg border border-line bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        {mode === "new"
          ? <Checkbox name="sendInvite" label="Send invitation now" defaultChecked hint="Emails a link to set their password. The link works once and expires in 72 hours." />
          : <p className="text-sm text-muted">The client signs in with their existing account. No invitation is sent.</p>}
        <SubmitButton pendingText="Saving…">{mode === "new" ? "Save client" : "Add company"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

function ExistingClientPicker({ q, setQ, filtered, picked, setPicked }: {
  q: string;
  setQ: (v: string) => void;
  filtered: ClientOption[];
  picked: string;
  setPicked: (v: string) => void;
}) {
  const err = useFieldError("existingUserId");
  return (
    <div className="space-y-2">
      <label htmlFor="client-search" className={labelClass}>Find the client</label>
      <input id="client-search" className={inputClass} placeholder="Search by name, email or company" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-72 overflow-y-auto rounded-md border border-line" role="radiogroup" aria-label="Clients">
        {filtered.length === 0 && <p className="p-3 text-sm text-muted">No client matches &ldquo;{q}&rdquo;.</p>}
        {filtered.map((c) => (
          <label key={c.id} className={`flex cursor-pointer items-start gap-2 border-b border-line px-3 py-2 text-sm last:border-0 ${picked === c.id ? "bg-brand-soft" : "hover:bg-zinc-50"}`}>
            <input type="radio" name="existingUserId" value={c.id} checked={picked === c.id} onChange={() => setPicked(c.id)} className="mt-1 accent-brand" />
            <span className="min-w-0">
              <span className="font-semibold text-ink">{c.name}</span> <span className="text-muted">· {c.email}</span>
              {c.companies.length > 0 && <span className="block truncate text-xs text-muted">{c.companies.join(", ")}</span>}
            </span>
          </label>
        ))}
      </div>
      {err && <p className="text-xs font-medium text-red-700">{err}</p>}
    </div>
  );
}
