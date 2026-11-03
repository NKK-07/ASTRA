"use client";
// The firm's products (docs/plan.md 6.1, M2-14). Facilities see only the product named in an application, never the other products.
import { useId, useMemo, useState, type FormEvent } from "react";
import { RequireCap } from "@/components/Guard";
import Shell from "@/components/Shell";
import { Alert, Button, Disclosure, EmptyState, Head, Input, Panel, RadioGroup, StatusLine, Tag, Textarea, useFocusFirstInvalid } from "@/components/ui";
import { dispatch, useApp } from "@/lib/client/store";
import { PRODUCT_CATEGORY_SUGGESTIONS } from "@/lib/core/reference";
import { energeticWords, productRows, type ProductRow } from "@/lib/domain/views/firm";

const toValue = (e: boolean | null): string => (e === true ? "yes" : e === false ? "no" : "unset");
const fromValue = (v: string): boolean | null => (v === "yes" ? true : v === "no" ? false : null);

function ProductForm({ editing, onDone }: { editing: ProductRow | null; onDone: () => void }) {
  const listId = useId();
  const [name, setName] = useState(editing?.name ?? "");
  const [category, setCategory] = useState(editing?.category ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [specs, setSpecs] = useState(editing?.specs ?? "");
  const [energetic, setEnergetic] = useState(toValue(editing?.energetic ?? null));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const formRef = useFocusFirstInvalid(errors);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setSaved("");
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = "Enter the product name.";
    if (!category.trim()) errs.category = "Enter a category, for example Rocket motor.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await dispatch("saveProduct", { ...(editing ? { id: editing.id } : {}), name, category, description, specs, energetic: fromValue(energetic) });
      if (editing) onDone();
      else { setSaved(`Added ${name.trim()}.`); setName(""); setCategory(""); setDescription(""); setSpecs(""); setEnergetic("unset"); }
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} className="pb stack" onSubmit={submit} noValidate aria-label={editing ? `Edit ${editing.name}` : "Add a product"}>
      <Input label="Product name" required value={name} maxLength={120} onChange={(e) => setName(e.target.value)} error={errors.name} />
      <Input label="Category" required value={category} maxLength={80} list={listId} onChange={(e) => setCategory(e.target.value)} error={errors.category}
        hint="Pick a suggestion or type your own. A facility's checklist may depend on it." />
      <datalist id={listId}>{PRODUCT_CATEGORY_SUGGESTIONS.map((c) => <option key={c} value={c} />)}</datalist>
      <Textarea label="Description" required={false} value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)}
        hint="What it is and what you want to test. The facility reads this when you apply." />
      <Textarea label="Specifications" required={false} value={specs} maxLength={2000} onChange={(e) => setSpecs(e.target.value)} hint="Dimensions, mass, materials, anything a range safety officer should know." />
      <RadioGroup legend="Does the item contain energetic material?" required={false} value={energetic} onChange={setEnergetic}
        hint="Propellant, explosive or pyrotechnic content. It is the default answer when you apply; you can change it for each application."
        options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }, { value: "unset", label: "Not stated yet" }]} />
      <Alert>{alert}</Alert>
      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">{editing ? "Save product" : "Add product"}</Button>
        {editing ? <Button variant="ghost" onClick={onDone} disabled={busy}>Cancel</Button> : null}
      </div>
      <StatusLine>{busy ? "Saving…" : saved}</StatusLine>
    </form>
  );
}

function ProductList({ rows, editingId, onEdit, onArchive }: { rows: ProductRow[]; editingId: string | null; onEdit: (p: ProductRow) => void; onArchive: (p: ProductRow) => void }) {
  return (
    <ul className="plain-rows">
      {rows.map((p) => (
        <li key={p.id} className="li">
          <div className="x">
            <b>{p.name}</b> <Tag>{p.category}</Tag> <span className="small muted">{energeticWords(p.energetic)}</span>
            {p.description ? <p className="small">{p.description}</p> : null}
            {p.specs ? <p className="small muted">{p.specs}</p> : null}
          </div>
          <div className="row">
            <Button onClick={() => onEdit(p)} disabled={editingId === p.id} aria-label={`Edit ${p.name}`}>Edit</Button>
            <Button variant="ghost" onClick={() => onArchive(p)} aria-label={`${p.archived ? "Bring back" : "Archive"} ${p.name}`}>{p.archived ? "Bring back" : "Archive"}</Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Products() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const rows = useMemo(() => productRows(db, session), [db, session]);
  const current = rows.filter((p) => !p.archived);
  const archived = rows.filter((p) => p.archived);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [alert, setAlert] = useState("");

  async function setArchived(p: ProductRow) {
    setAlert("");
    try {
      await dispatch("saveProduct", { id: p.id, name: p.name, category: p.category, description: p.description, specs: p.specs, energetic: p.energetic, archived: !p.archived });
      if (editing?.id === p.id) setEditing(null);
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    }
  }

  const form = editing ? <ProductForm key={editing.id} editing={editing} onDone={() => setEditing(null)} /> : adding ? <ProductForm key="new" editing={null} onDone={() => setAdding(false)} /> : null;
  return (
    <>
      <Head eyebrow="Firm" title="Products" sub="The items you want to test. Facilities see only the product named in an application, never your other products."
        right={!form ? <Button variant="primary" onClick={() => setAdding(true)}>Add a product</Button> : undefined} />
      {form ? (
        <Panel title={editing ? `Edit “${editing.name}”` : "Add a product"} actions={adding && !editing ? <Button variant="ghost" onClick={() => setAdding(false)}>Close</Button> : undefined}>{form}</Panel>
      ) : null}
      <Alert>{alert}</Alert>
      <Panel title="Your products" meta={`${current.length} ${current.length === 1 ? "product" : "products"}`}>
        {current.length === 0 ? (
          <EmptyState title="No products yet" action={!form ? <Button variant="primary" onClick={() => setAdding(true)}>Add a product</Button> : undefined}>
            Add the item you want to test. Facilities see only the product named in an application, never your other products.
          </EmptyState>
        ) : (
          <div className="pb"><ProductList rows={current} editingId={editing?.id ?? null} onEdit={(p) => { setAdding(false); setEditing(p); }} onArchive={setArchived} /></div>
        )}
      </Panel>
      {archived.length > 0 ? (
        <Disclosure summary={`${archived.length} archived ${archived.length === 1 ? "product" : "products"}`}>
          <ProductList rows={archived} editingId={null} onEdit={(p) => { setAdding(false); setEditing(p); }} onArchive={setArchived} />
        </Disclosure>
      ) : null}
    </>
  );
}

export default function FirmProductsPage() {
  return (
    <Shell title="Products" crumbs={[{ label: "Firm", href: "/firm" }, { label: "Products" }]}>
      <RequireCap cap="firm.edit_profile">
        <Products />
      </RequireCap>
    </Shell>
  );
}
