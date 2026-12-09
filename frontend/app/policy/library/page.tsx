"use client";

import { useState } from "react";

import { RecordDetails } from "@/components/RecordDetails";
import { ApiError, deletePolicyDocument, detectConflicts, listPolicyDocuments, uploadPolicyDocument } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatTime } from "@/lib/format";
import type { PolicyConflicts } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT, LABEL } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const MAX_BYTES = 10 * 1024 * 1024;

function parsePositive(value: string): number | undefined {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export default function PolicyLibraryPage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const docs = useLoad(listPolicyDocuments, token, isAdmin);

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [uploadKey, setUploadKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [minShared, setMinShared] = useState("");
  const [maxCandidates, setMaxCandidates] = useState("");
  const [checking, setChecking] = useState(false);
  const [conflicts, setConflicts] = useState<PolicyConflicts | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Policy library</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">The policy library is only available to administrators.</p>
      </div>
    );
  }

  async function handleUpload(event: { preventDefault: () => void }) {
    event.preventDefault();
    if (file === null) {
      setUploadMessage({ ok: false, text: "Choose a PDF or DOCX file first." });
      return;
    }
    if (file.size > MAX_BYTES) {
      setUploadMessage({ ok: false, text: "That file is larger than 10 MB." });
      return;
    }
    setUploading(true);
    setUploadMessage(null);
    try {
      const created = await uploadPolicyDocument(token, file, title);
      setUploadMessage({ ok: true, text: `Uploaded "${created.title}" (${created.chunk_count} passages).` });
      setFile(null);
      setTitle("");
      setUploadKey((k) => k + 1);
      docs.reload();
    } catch (err) {
      setUploadMessage({ ok: false, text: err instanceof ApiError ? err.message : "Upload failed. Please try again." });
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(id: number) {
    setDeletingId(id);
    setConfirmId(null);
    setDeleteError(null);
    try {
      await deletePolicyDocument(token, id);
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Delete failed. Please try again.");
    } finally {
      setDeletingId(null);
      docs.reload();
    }
  }

  async function handleConflicts(event: { preventDefault: () => void }) {
    event.preventDefault();
    setChecking(true);
    setConflictError(null);
    setConflicts(null);
    try {
      setConflicts(
        await detectConflicts(token, {
          min_shared_terms: parsePositive(minShared),
          max_candidates: parsePositive(maxCandidates),
        }),
      );
    } catch (err) {
      setConflictError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setChecking(false);
    }
  }

  const documents = docs.data?.documents ?? [];
  const found = conflicts?.conflicts ?? [];

  return (
    <div className="max-w-4xl space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Policy library</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Upload PDF or DOCX policy documents (up to 10 MB). Policy Q&amp;A answers only from what is uploaded here.
        </p>
      </header>

      <form onSubmit={handleUpload} className={CARD}>
        <h2 className="text-sm font-medium">Upload a document</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="policy-file" className={LABEL}>
              File
            </label>
            <input
              key={uploadKey}
              id="policy-file"
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              className="block w-full text-sm"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="policy-title" className={LABEL}>
              Title (optional)
            </label>
            <input
              id="policy-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={200}
              className={INPUT}
            />
          </div>
        </div>
        {uploadMessage && (
          <p role={uploadMessage.ok ? "status" : "alert"} className={uploadMessage.ok ? "text-sm" : ERROR_TEXT}>
            {uploadMessage.text}
          </p>
        )}
        <button type="submit" disabled={uploading} className={BUTTON_PRIMARY}>
          {uploading ? "Uploading..." : "Upload"}
        </button>
      </form>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Documents</h2>
        {docs.loading && <p className="text-sm">Loading...</p>}
        {docs.error && (
          <p role="alert" className={ERROR_TEXT}>
            {docs.error}
          </p>
        )}
        {deleteError && (
          <p role="alert" className={ERROR_TEXT}>
            {deleteError}
          </p>
        )}
        {docs.data && documents.length === 0 && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">No documents yet. Upload one above.</p>
        )}
        {documents.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
                <tr>
                  <th className="px-3 py-2 font-medium">Title</th>
                  <th className="px-3 py-2 font-medium">File</th>
                  <th className="px-3 py-2 font-medium">Uploaded</th>
                  <th className="px-3 py-2 font-medium">Passages</th>
                  <th className="px-3 py-2 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {documents.map((doc) => (
                  <tr key={doc.id} className="border-t border-zinc-200 dark:border-zinc-800">
                    <td className="px-3 py-2">{doc.title}</td>
                    <td className="px-3 py-2 break-all">{doc.source_filename}</td>
                    <td className="whitespace-nowrap px-3 py-2">{formatTime(doc.uploaded_at)}</td>
                    <td className="px-3 py-2">{doc.chunk_count}</td>
                    <td className="px-3 py-2">
                      {confirmId === doc.id ? (
                        <span className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleDelete(doc.id)}
                            className="text-sm font-medium text-red-600 underline dark:text-red-400"
                          >
                            Confirm delete
                          </button>
                          <button type="button" onClick={() => setConfirmId(null)} className="text-sm underline">
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={deletingId === doc.id}
                          onClick={() => setConfirmId(doc.id)}
                          className="text-sm underline disabled:opacity-50"
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Conflict check</h2>
        <form onSubmit={handleConflicts} className={CARD}>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Looks for passages in different documents that may contradict each other. The AI reviews only likely
            candidates, so this can take a while. Leave the numbers blank to use the server defaults.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="min-shared" className={LABEL}>
                Minimum shared terms
              </label>
              <input
                id="min-shared"
                type="number"
                min={1}
                value={minShared}
                onChange={(event) => setMinShared(event.target.value)}
                className={INPUT}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="max-candidates" className={LABEL}>
                Maximum candidates
              </label>
              <input
                id="max-candidates"
                type="number"
                min={1}
                value={maxCandidates}
                onChange={(event) => setMaxCandidates(event.target.value)}
                className={INPUT}
              />
            </div>
          </div>
          {conflictError && (
            <p role="alert" className={ERROR_TEXT}>
              {conflictError}
            </p>
          )}
          <button type="submit" disabled={checking} className={BUTTON_SECONDARY}>
            {checking ? "Checking..." : "Run conflict check"}
          </button>
        </form>

        {conflicts && (
          <section aria-live="polite" className={CARD}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-zinc-500">Candidates checked</dt>
              <dd>{conflicts.candidates_checked ?? 0}</dd>
              <dt className="text-zinc-500">Skipped</dt>
              <dd>{conflicts.candidates_skipped ?? 0}</dd>
              <dt className="text-zinc-500">Undetermined</dt>
              <dd>{conflicts.undetermined ?? 0}</dd>
              <dt className="text-zinc-500">Passages considered</dt>
              <dd>{conflicts.chunks_considered ?? 0}</dd>
            </dl>
            {found.length === 0 ? (
              <p className="text-sm">No conflicts found among the candidates checked.</p>
            ) : (
              <ul className="space-y-4">
                {found.map((conflict, index) => (
                  <li key={index} className="rounded border border-zinc-200 p-4 dark:border-zinc-800">
                    <RecordDetails record={conflict} />
                  </li>
                ))}
              </ul>
            )}
            {conflicts.reasoning && (
              <details>
                <summary className="cursor-pointer text-sm font-medium">How this was produced</summary>
                <p className="whitespace-pre-wrap pt-3 text-sm">{conflicts.reasoning}</p>
              </details>
            )}
          </section>
        )}
      </section>
    </div>
  );
}