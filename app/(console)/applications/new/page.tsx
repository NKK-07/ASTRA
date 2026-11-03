"use client";
// Start an application (docs/plan.md 6.1, M3-06): product, tests, scheme and the energetic yes/no, then "Create draft".
// The facility comes from the query string (`?facility=ORG-0002`), read with useQuery. Nothing is sent to the facility until submit.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { RequireCap } from "@/components/Guard";
import Shell from "@/components/Shell";
import { Alert, Button, ButtonLink, Checkbox, EmptyState, Head, Panel, RadioGroup, Select, StatusLine, useFocusFirstInvalid } from "@/components/ui";
import { useQuery } from "@/lib/client/query";
import { dispatch, useApp } from "@/lib/client/store";
import { newApplicationModel, type NewApplicationChoices } from "@/lib/domain/views/inbox";

const OWN = "own";
const toValue = (e: boolean | null): string => (e === true ? "yes" : e === false ? "no" : "unset");
const fromValue = (v: string): boolean | null => (v === "yes" ? true : v === "no" ? false : null);

function Form({ choices }: { choices: NewApplicationChoices }) {
  const router = useRouter();
  const { facility, products, tests, schemes } = choices;
  const only = products.length === 1 ? products[0] : null;
  const [productId, setProductId] = useState(only?.id ?? "");
  const [testIds, setTestIds] = useState<string[]>([]);
  const [scheme, setScheme] = useState(OWN);
  const [energetic, setEnergetic] = useState(toValue(only?.energetic ?? null));
  const [touched, setTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useFocusFirstInvalid(errors);

  const availableSchemes = useMemo(() => schemes.filter((s) => s.productIds.length === 0 || s.productIds.includes(productId)), [schemes, productId]);

  function chooseProduct(id: string) {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    if (!touched) setEnergetic(toValue(p?.energetic ?? null));
    const still = schemes.find((s) => s.id === scheme && (s.productIds.length === 0 || s.productIds.includes(id)));
    if (scheme !== OWN && !still) setScheme(OWN);
  }

  function toggleTest(id: string, on: boolean) {
    setTestIds((cur) => (on ? [...cur, id] : cur.filter((x) => x !== id)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert("");
    const errs: Record<string, string> = {};
    if (!productId) errs.product = "Choose the product you want to test.";
    if (testIds.length === 0) errs.tests = "Choose at least one test.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const { applicationId } = await dispatch("createDraft", {
        facilityId: facility.id, productId, testIds: tests.filter((t) => testIds.includes(t.id)).map((t) => t.id),
        schemeLinkId: scheme === OWN ? null : scheme, energeticItem: fromValue(energetic)
      });
      router.push(`/applications/${applicationId}`);
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. No draft was created.");
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} className="pb stack" onSubmit={submit} noValidate aria-label={`Start an application to ${facility.name}`}>
      <Select label="Product" required value={productId} onChange={(e) => chooseProduct(e.target.value)} error={errors.product}
        hint="Only this product is shared with the facility. Your other products stay private.">
        <option value="">Choose a product</option>
        {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.category})</option>)}
      </Select>

      <fieldset className="field" aria-invalid={errors.tests ? true : undefined} aria-describedby={errors.tests ? "tests-error" : undefined}>
        <legend>Tests <span className="req">(required)</span></legend>
        <p className="hint">The tests {facility.name} runs. Choose every test you want to book.</p>
        {tests.map((t) => (
          <Checkbox key={t.id} label={<>{t.name}{t.family ? <span className="muted"> · {t.family}</span> : null}</>}
            checked={testIds.includes(t.id)} onChange={(e) => toggleTest(t.id, e.target.checked)} />
        ))}
        {errors.tests ? <p className="error" id="tests-error" role="alert">{errors.tests}</p> : null}
      </fieldset>

      <RadioGroup legend="Scheme" required value={scheme} onChange={setScheme}
        hint="Whether this work is funded by a scheme changes which documents the facility asks for."
        options={[
          ...availableSchemes.map((s) => ({ value: s.id, label: s.label, hint: s.funded ? "Funded scheme" : undefined })),
          { value: OWN, label: "Own initiative", hint: "No scheme" }
        ]} />
      {schemes.length === 0 ? (
        <p className="small muted">To choose a scheme, add it first under <Link href="/firm/documents">Documents</Link>.</p>
      ) : null}

      <RadioGroup legend="Does the item contain energetic material?" required={false} value={energetic}
        onChange={(v) => { setEnergetic(v); setTouched(true); }}
        hint="Propellant, explosive or pyrotechnic content. If you are not sure, leave it as not stated; the checklist will ask you before you can submit."
        options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }, { value: "unset", label: "Not stated yet" }]} />

      <Alert>{alert}</Alert>
      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Creating…">Create draft</Button>
        <ButtonLink href={`/facilities/${encodeURIComponent(facility.id)}`} variant="ghost">Cancel</ButtonLink>
      </div>
      <StatusLine>{busy ? "Creating the draft…" : ""}</StatusLine>
    </form>
  );
}

function NewApplication() {
  const { facility: facilityId } = useQuery();
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const model = useMemo(() => newApplicationModel(db, session, facilityId), [db, session, facilityId]);

  if (model.status === "no_facility") {
    return (
      <>
        <Head title="Start an application" />
        <Panel><EmptyState title="Choose a facility first" action={<ButtonLink href="/facilities" variant="primary">Find a facility</ButtonLink>}>
          An application is always made to one facility. Pick the facility, then start the application from its page.
        </EmptyState></Panel>
      </>
    );
  }
  if (model.status === "unavailable") {
    return (
      <>
        <Head title="Start an application" />
        <Panel><EmptyState title="This facility is not accepting applications yet." action={<ButtonLink href="/facilities" variant="primary">Find a facility</ButtonLink>} /></Panel>
      </>
    );
  }
  if (model.status === "no_products") {
    return (
      <>
        <Head eyebrow={<Link href={`/facilities/${encodeURIComponent(model.facility.id)}`}>{model.facility.name}</Link>} title="Start an application" />
        <Panel><EmptyState title="Add a product first" action={<ButtonLink href="/firm/products" variant="primary">Add a product</ButtonLink>}>
          An application names the product you want to test. Add it under Products, then come back.
        </EmptyState></Panel>
      </>
    );
  }
  const f = model.choices.facility;
  return (
    <>
      <Head eyebrow={<Link href={`/facilities/${encodeURIComponent(f.id)}`}>{f.name}</Link>} title="Start an application"
        sub="This creates a draft that only your firm can see. Nothing goes to the facility until you submit." />
      <Panel title={`Application to ${f.name}`}><Form key={f.id} choices={model.choices} /></Panel>
    </>
  );
}

export default function NewApplicationPage() {
  return (
    <Shell title="Start an application" crumbs={[{ label: "Applications", href: "/applications" }, { label: "Start an application" }]}>
      <RequireCap cap="firm.apply">
        <NewApplication />
      </RequireCap>
    </Shell>
  );
}
