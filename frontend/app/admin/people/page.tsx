"use client";

import { useState, type ReactNode } from "react";

import { Pill } from "@/components/Pill";
import { createAdminUser, editAdminUser, listAdminUsers, resetUserPassword, setUserRole } from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { AdminUser } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT, LABEL } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const CLEARANCES = [0, 1, 2, 3, 4, 5];

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      {children}
    </div>
  );
}

function ClearanceSelect({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={INPUT}>
      {CLEARANCES.map((level) => (
        <option key={level} value={String(level)}>
          {level}
        </option>
      ))}
    </select>
  );
}

function ApproverSelect({
  id,
  value,
  onChange,
  people,
  exclude,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  people: AdminUser[];
  exclude?: string;
}) {
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={INPUT}>
      <option value="">(none)</option>
      {people
        .filter((person) => person.id !== exclude)
        .map((person) => (
          <option key={person.id} value={person.id}>
            {person.name} ({person.id})
          </option>
        ))}
    </select>
  );
}

function AddPersonForm({
  token,
  people,
  onDone,
}: {
  token: string;
  people: AdminUser[];
  onDone: (message: string) => void;
}) {
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [department, setDepartment] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [clearance, setClearance] = useState("1");
  const [approver, setApprover] = useState("");
  const [admin, setAdmin] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await createAdminUser(token, {
        id: id.trim(),
        name: name.trim(),
        department: department.trim(),
        role: jobTitle.trim(),
        clearance_level: Number(clearance),
        reports_to: approver,
        admin,
        ...(password !== "" ? { password } : {}),
      });
      onDone(
        result.generated_password
          ? `Created ${result.user.id}. Their password, shown once: ${result.generated_password}`
          : `Created ${result.user.id}.`,
      );
    } catch (err) {
      setError(messageOf(err, "Could not add the person. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label="Add a person" className={CARD}>
      <h2 className="text-sm font-medium">Add a person</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="new-id" label="User ID">
          <input id="new-id" value={id} onChange={(event) => setId(event.target.value)} maxLength={64} className={INPUT} />
        </Field>
        <Field id="new-name" label="Name">
          <input id="new-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} className={INPUT} />
        </Field>
        <Field id="new-department" label="Department">
          <input
            id="new-department"
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
            maxLength={100}
            className={INPUT}
          />
        </Field>
        <Field id="new-title" label="Job title">
          <input id="new-title" value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} maxLength={100} className={INPUT} />
        </Field>
        <Field id="new-clearance" label="Clearance">
          <ClearanceSelect id="new-clearance" value={clearance} onChange={setClearance} />
        </Field>
        <Field id="new-approver" label="Approver">
          <ApproverSelect id="new-approver" value={approver} onChange={setApprover} people={people} />
        </Field>
        <Field id="new-password" label="Password (optional)">
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Leave empty to generate one"
            maxLength={128}
            className={INPUT}
          />
        </Field>
        <label className="flex items-center gap-2 self-end text-sm">
          <input type="checkbox" checked={admin} onChange={(event) => setAdmin(event.target.checked)} />
          Make this person an administrator
        </label>
      </div>
      {error && (
        <p role="alert" className={ERROR_TEXT}>
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={BUTTON_PRIMARY}>
        {busy ? "Adding..." : "Create person"}
      </button>
    </form>
  );
}

function PersonEditor({
  token,
  person,
  people,
  isSelf,
  onChanged,
}: {
  token: string;
  person: AdminUser;
  people: AdminUser[];
  isSelf: boolean;
  onChanged: (message: string) => void;
}) {
  const [name, setName] = useState(person.name);
  const [department, setDepartment] = useState(person.department);
  const [jobTitle, setJobTitle] = useState(person.role);
  const [clearance, setClearance] = useState(String(person.clearance_level));
  const [approver, setApprover] = useState(person.reports_to);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError(null);
    try {
      onChanged(await action());
    } catch (err) {
      setError(messageOf(err, "That did not work. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const isAdmin = person.api_role === "admin";

  return (
    <section aria-label="Edit person" className={CARD}>
      <h2 className="text-sm font-medium">
        Edit {person.name} ({person.id})
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="edit-name" label="Name">
          <input id="edit-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} className={INPUT} />
        </Field>
        <Field id="edit-department" label="Department">
          <input
            id="edit-department"
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
            maxLength={100}
            className={INPUT}
          />
        </Field>
        <Field id="edit-title" label="Job title">
          <input id="edit-title" value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} maxLength={100} className={INPUT} />
        </Field>
        <Field id="edit-clearance" label="Clearance">
          <ClearanceSelect id="edit-clearance" value={clearance} onChange={setClearance} />
        </Field>
        <Field id="edit-approver" label="Approver">
          <ApproverSelect id="edit-approver" value={approver} onChange={setApprover} people={people} exclude={person.id} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy}
          className={BUTTON_PRIMARY}
          onClick={() =>
            run(async () => {
              await editAdminUser(token, person.id, {
                name: name.trim(),
                department: department.trim(),
                role: jobTitle.trim(),
                clearance_level: Number(clearance),
                reports_to: approver,
              });
              return `Saved changes to ${person.id}.`;
            })
          }
        >
          Save changes
        </button>
        <button
          type="button"
          disabled={busy || isSelf}
          title={isSelf ? "You cannot block yourself" : undefined}
          className={BUTTON_SECONDARY}
          onClick={() =>
            run(async () => {
              await editAdminUser(token, person.id, { is_blacklisted: !person.is_blacklisted });
              return person.is_blacklisted ? `${person.id} is no longer blocked.` : `${person.id} is now blocked.`;
            })
          }
        >
          {person.is_blacklisted ? "Unblock this person" : "Block this person"}
        </button>
        <button
          type="button"
          disabled={busy || isSelf}
          title={isSelf ? "You cannot change your own administrator role" : undefined}
          className={BUTTON_SECONDARY}
          onClick={() =>
            run(async () => {
              await setUserRole(token, person.id, isAdmin ? "user" : "admin");
              return isAdmin ? `${person.id} is now an ordinary user.` : `${person.id} is now an administrator.`;
            })
          }
        >
          {isAdmin ? "Remove administrator" : "Make administrator"}
        </button>
      </div>
      <div className="space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <Field id="edit-password" label="Reset the password">
          <input
            id="edit-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Leave empty to generate one"
            maxLength={128}
            className={INPUT}
          />
        </Field>
        <button
          type="button"
          disabled={busy}
          className={BUTTON_SECONDARY}
          onClick={() =>
            run(async () => {
              const result = await resetUserPassword(token, person.id, password === "" ? undefined : password);
              return result.generated_password
                ? `New password for ${person.id}, shown once: ${result.generated_password}`
                : `Password set for ${person.id}.`;
            })
          }
        >
          Reset password
        </button>
      </div>
      {error && (
        <p role="alert" className={ERROR_TEXT}>
          {error}
        </p>
      )}
    </section>
  );
}

export default function PeoplePage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const { data, error, loading, reload } = useLoad(listAdminUsers, token, isAdmin);
  const [adding, setAdding] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">People management is only available to administrators.</p>
      </div>
    );
  }

  const people = data?.users ?? [];
  const selected = people.find((person) => person.id === selectedId) ?? null;

  function changed(message: string) {
    setNotice(message);
    setAdding(false);
    reload();
  }

  return (
    <div className="max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Add people, change their details, block them, and manage who is an administrator. Nobody is ever deleted, because past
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
          {adding ? "Close the form" : "Add a person"}
        </button>
      </div>
      {adding && <AddPersonForm token={token} people={people} onDone={changed} />}

      {loading && <p className="text-sm">Loading...</p>}
      {people.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th className="px-3 py-2 font-medium">ID</th>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Department</th>
                <th className="px-3 py-2 font-medium">Job title</th>
                <th className="px-3 py-2 font-medium">Clearance</th>
                <th className="px-3 py-2 font-medium">Approver</th>
                <th className="px-3 py-2 font-medium">Access</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.id} className="border-t border-zinc-200 dark:border-zinc-800">
                  <td className="whitespace-nowrap px-3 py-2">{person.id}</td>
                  <td className="px-3 py-2">{person.name}</td>
                  <td className="px-3 py-2">{person.department}</td>
                  <td className="px-3 py-2">{person.role}</td>
                  <td className="px-3 py-2">{person.clearance_level}</td>
                  <td className="px-3 py-2">{person.reports_to || "-"}</td>
                  <td className="px-3 py-2">
                    {person.api_role === "admin" ? <Pill tone="warn">Administrator</Pill> : <span className="text-zinc-500">User</span>}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {person.is_blacklisted && <Pill tone="bad">Blocked</Pill>}
                      {!person.can_sign_in && <Pill>No password</Pill>}
                      {!person.is_blacklisted && person.can_sign_in && <Pill tone="good">Active</Pill>}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      aria-label={`Edit ${person.id}`}
                      onClick={() => setSelectedId(person.id)}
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

      {selected && (
        <PersonEditor
          key={JSON.stringify(selected)}
          token={token}
          person={selected}
          people={people}
          isSelf={selected.id === user.user_id}
          onChanged={changed}
        />
      )}
    </div>
  );
}