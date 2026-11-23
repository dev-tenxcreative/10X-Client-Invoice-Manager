"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { acceptSignatureAction, acceptSignedCopyAction } from "@/app/actions/portal";
import { buttonClass } from "@/components/ui";
import { ActionForm, Checkbox, Field, FileField, SubmitButton, useFieldError } from "./action-form";

type Mode = "signature" | "upload";

/**
 * The two ways a client can sign a proposal:
 *  1. Digital signature: upload an image of their signature; it is placed in the Acceptance section.
 *  2. Download the PDF, sign it, and upload the signed copy.
 */
export function ProposalSignForms({ id, reference, total, companyName, defaultName, defaultDesignation }: {
  id: string;
  reference: string;
  total: string;
  companyName: string;
  defaultName: string;
  defaultDesignation?: string;
}) {
  const [mode, setMode] = useState<Mode>("signature");
  const summary = `You are signing ${reference} for ${total} on behalf of ${companyName}. We will record your name, designation, the time and your IP address.`;

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="How would you like to sign?" className="grid grid-cols-2 gap-2">
        {([["signature", "Digital signature"], ["upload", "Upload signed copy"]] as const).map(([key, label]) => (
          <button key={key} type="button" role="radio" aria-checked={mode === key} onClick={() => setMode(key)}
            className={clsx("rounded-md border px-3 py-2 text-sm font-semibold", mode === key ? "border-brand bg-red-50 text-brand" : "border-line bg-white text-ink hover:bg-zinc-50")}>
            {label}
          </button>
        ))}
      </div>

      {mode === "signature" ? (
        <ActionForm action={acceptSignatureAction} className="space-y-3"
          confirm={{ title: "Sign this proposal?", summary: `${summary} Your signature will be added to the Acceptance section.`, confirmLabel: "Sign and accept" }}>
          <p className="text-sm text-muted">Upload a picture of your signature. We place it in the Acceptance section of the proposal.</p>
          <input type="hidden" name="id" value={id} />
          <SignatureInput />
          <Field name="name" label="Your full name" defaultValue={defaultName} required />
          <Field name="designation" label="Your designation" defaultValue={defaultDesignation} required />
          <Checkbox name="agree" label={<>I agree to this proposal and its terms on behalf of <strong>{companyName}</strong>, and this image is my signature.</>} />
          <SubmitButton pendingText="Signing…">Sign and accept</SubmitButton>
        </ActionForm>
      ) : (
        <ActionForm action={acceptSignedCopyAction} className="space-y-3"
          confirm={{ title: "Submit your signed copy?", summary, confirmLabel: "Submit signed copy" }}>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
            <li><a href={`/api/proposals/${id}/pdf`} className="font-medium text-brand hover:underline">Download the proposal PDF</a>.</li>
            <li>Print and sign it, or sign it in a PDF app.</li>
            <li>Upload the signed copy here.</li>
          </ol>
          <a href={`/api/proposals/${id}/pdf`} className={buttonClass("secondary", "w-full justify-center")}>Download PDF to sign</a>
          <input type="hidden" name="id" value={id} />
          <FileField name="file" label="Signed copy" required hint="PDF, or a scan or photo (JPG or PNG), up to 10 MB." />
          <Field name="name" label="Signed by (full name)" defaultValue={defaultName} required />
          <Field name="designation" label="Your designation" defaultValue={defaultDesignation} required />
          <SubmitButton pendingText="Uploading…">Submit signed copy</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

/** Signature image picker with a preview. PNG with a transparent or white background works best. */
function SignatureInput() {
  const err = useFieldError("signature");
  const [preview, setPreview] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  return (
    <div>
      <label htmlFor="f-signature" className="mb-1 block text-sm font-medium text-ink">Signature image<span className="text-brand"> *</span></label>
      <input id="f-signature" type="file" name="signature" accept=".png,.jpg,.jpeg,image/png,image/jpeg" required aria-invalid={Boolean(err || problem)}
        onChange={(e) => {
          const f = e.target.files?.[0];
          setProblem(null);
          setPreview((old) => { if (old) URL.revokeObjectURL(old); return f ? URL.createObjectURL(f) : null; });
          if (f && f.size > 2 * 1024 * 1024) setProblem("The signature image must be smaller than 2 MB.");
          else if (f && !/^image\/(png|jpeg)$/.test(f.type)) setProblem("Please choose a PNG or JPG image.");
        }}
        className="block w-full text-sm text-muted file:mr-3 file:rounded-md file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-ink hover:file:bg-zinc-200" />
      <p className="mt-1 text-xs text-muted">PNG or JPG, up to 2 MB. Sign on white paper and take a clear photo, or use a PNG with a transparent background.</p>
      {preview && (
        <div className="mt-2 rounded-md border border-dashed border-line bg-white p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="Signature preview" className="mx-auto max-h-20 max-w-full object-contain" />
          <div className="mt-1 border-t border-ink pt-1 text-center text-xs text-muted">Signature preview</div>
        </div>
      )}
      {(problem || err) && <p className="mt-1 text-xs font-medium text-red-700">{problem || err}</p>}
    </div>
  );
}
