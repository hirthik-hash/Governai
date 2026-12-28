"use client";

import { useState } from "react";

import { Field } from "@/components/Field";
import { Pill } from "@/components/Pill";
import { createAdminResource, editAdminResource, listAdminResources } from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { AdminResource } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const SENSITIVITIES = [
  { value: "public", label: "Public" },
  { value: "internal", label: "Internal" },
  { value: "restricted", label: "Restricted" },
  { value: "top_secret", label: "Top secret" },
];
const TONES = { public: "good", internal: "neutral", restricted: "warn", top_secret: "bad" } as const;

function toneOf(sensitivity: string): "good" | "neutral" | "warn" | "bad" {
  return sensitivity in TONES ? TONES[sensitivity as keyof typeof TONES] : "neutral";
}

function labelOf(sensitivity: string): string {
  return SENSITIVITIES.find((option) => option.value === sensitivity)?.label ?? sensitivity;
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function SensitivitySelect({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={INPUT}>
      {SENSITIVITIES.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function TypeList() {
  return (
    <datalist id="resource-types">
      <option value="document" />
      <option value="database" />
      <option value="system" />
    </datalist>
  );
}

function AddResourceForm({ token, onDone }: { token: string; onDone: (message: string) => void }) {
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [department, setDepartment] = useState("");
  const [sensitivity, setSensitivity] = useState("public");
  const [kind, setKind] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await createAdminResource(token, {
        id: id.trim(),
        name: name.trim(),
        department: department.trim(),
        sensitivity,
        resource_type: kind.trim(),
      });
      onDone(`Added ${created.id}.`);
    } catch (err) {
      setError(messageOf(err, "Could not add the resource. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label="Add a resource" className={CARD}>
      <h2 className="text-sm font-medium">Add a resource</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="res-id" label="Resource ID">
          <input id="res-id" value={id} onChange={(event) => setId(event.target.value)} maxLength={64} className={INPUT} />
        </Field>
        <Field id="res-name" label="Name">
          <input id="res-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} className={INPUT} />
        </Field>
        <Field id="res-department" label="Department">
          <input
            id="res-department"
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
            maxLength={100}
            className={INPUT}
          />
        </Field>
        <Field id="res-sensitivity" label="Sensitivity">
          <SensitivitySelect id="res-sensitivity" value={sensitivity} onChange={setSensitivity} />
        </Field>
        <Field id="res-type" label="Type">
          <input
            id="res-type"
            list="resource-types"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            maxLength={100}
            className={INPUT}
          />
          <TypeList />
        </Field>
      </div>
      {error && (
        <p role="alert" className={ERROR_TEXT}>
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={BUTTON_PRIMARY}>
        {busy ? "Adding..." : "Create resource"}
      </button>
    </form>
  );
}

function ResourceEditor({
  token,
  resource,
  onChanged,
}: {
  token: string;
  resource: AdminResource;
  onChanged: (message: string) => void;
}) {
  const [name, setName] = useState(resource.name);
  const [department, setDepartment] = useState(resource.department);
  const [sensitivity, setSensitivity] = useState(resource.sensitivity);
  const [kind, setKind] = useState(resource.resource_type);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await editAdminResource(token, resource.id, {
        name: name.trim(),
        department: department.trim(),
        sensitivity,
        resource_type: kind.trim(),
      });
      onChanged(`Saved changes to ${resource.id}.`);
    } catch (err) {
      setError(messageOf(err, "That did not work. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Edit resource" className={CARD}>
      <h2 className="text-sm font-medium">
        Edit {resource.name} ({resource.id})
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="edit-res-name" label="Name">
          <input id="edit-res-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} className={INPUT} />
        </Field>
        <Field id="edit-res-department" label="Department">
          <input
            id="edit-res-department"
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
            maxLength={100}
            className={INPUT}
          />
        </Field>
        <Field id="edit-res-sensitivity" label="Sensitivity">
          <SensitivitySelect id="edit-res-sensitivity" value={sensitivity} onChange={setSensitivity} />
        </Field>
        <Field id="edit-res-type" label="Type">
          <input
            id="edit-res-type"
            list="resource-types"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            maxLength={100}
            className={INPUT}
          />
          <TypeList />
        </Field>
      </div>
      <p className="text-xs text-zinc-500">Changes apply to the next request. Decisions already made are not affected.</p>
      {error && (
        <p role="alert" className={ERROR_TEXT}>
          {error}
        </p>
      )}
      <button type="button" disabled={busy} onClick={save} className={BUTTON_PRIMARY}>
        Save changes
      </button>
    </section>
  );
}

export default function ResourcesPage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const { data, error, loading, reload } = useLoad(listAdminResources, token, isAdmin);
  const [adding, setAdding] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Resources</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Resource management is only available to administrators.</p>
      </div>
    );
  }

  const resources = data?.resources ?? [];
  const selected = resources.find((resource) => resource.id === selectedId) ?? null;

  function changed(message: string) {
    setNotice(message);
    setAdding(false);
    reload();
  }

  return (
    <div className="max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Resources</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          The things people ask for. The sensitivity sets the clearance needed. Resources are never deleted, because past
          decisions refer to them. Every change is recorded.
        </p>
      </header>

      {notice && (
        <p
          role="status"
          data-testid="notice"
          className="break-all rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
        >
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className={ERROR_TEXT}>
          {error}
        </p>
      )}

      <div>
        <button type="button" onClick={() => setAdding((open) => !open)} className={BUTTON_SECONDARY}>
          {adding ? "Close the form" : "Add a resource"}
        </button>
      </div>
      {adding && <AddResourceForm token={token} onDone={changed} />}

      {loading && <p className="text-sm">Loading...</p>}
      {resources.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th className="px-3 py-2 font-medium">ID</th>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Department</th>
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 font-medium">Sensitivity</th>
                <th className="px-3 py-2 font-medium">Clearance needed</th>
                <th className="px-3 py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {resources.map((resource) => (
                <tr key={resource.id} className="border-t border-zinc-200 dark:border-zinc-800">
                  <td className="whitespace-nowrap px-3 py-2">{resource.id}</td>
                  <td className="px-3 py-2">{resource.name}</td>
                  <td className="px-3 py-2">{resource.department}</td>
                  <td className="px-3 py-2">{resource.resource_type}</td>
                  <td className="px-3 py-2">
                    <Pill tone={toneOf(resource.sensitivity)}>{labelOf(resource.sensitivity)}</Pill>
                  </td>
                  <td className="px-3 py-2">{resource.required_clearance}</td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      aria-label={`Edit ${resource.id}`}
                      onClick={() => setSelectedId(resource.id)}
                      className="rounded border border-zinc-300 px-3 py-1 text-sm font-medium dark:border-zinc-700"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && <ResourceEditor key={JSON.stringify(selected)} token={token} resource={selected} onChanged={changed} />}
    </div>
  );
}