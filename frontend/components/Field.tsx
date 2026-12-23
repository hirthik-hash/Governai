import type { ReactNode } from "react";

import { LABEL } from "@/lib/ui";

/** A label and the form control it belongs to. */
export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      {children}
    </div>
  );
}