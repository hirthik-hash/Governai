// Names from the demo dataset, used only as form suggestions and friendlier labels.
// The backend stays the source of truth: an id that is not listed just shows as the raw id.
export const DEMO_RESOURCES: Record<string, string> = {
  "resource-001": "Employee Handbook",
  "resource-002": "Team Sprint Board",
  "resource-003": "Q4 Financial Report",
  "resource-004": "Production Database",
  "resource-005": "Employee Salary Records",
  "resource-006": "Merger Negotiation Documents",
  "resource-007": "Company Blog Drafts",
  "resource-008": "Security Incident Log",
  "resource-009": "Employee Benefits Guide",
  "resource-010": "Legal Case Archive",
  "resource-011": "Contract Templates",
  "resource-012": "Litigation Hold Register",
  "resource-013": "Deployment Pipeline Config",
  "resource-014": "Incident Response Playbook",
  "resource-015": "Vulnerability Scan Reports",
  "resource-016": "Vendor Payment Ledger",
  "resource-017": "Warehouse Inventory System",
  "resource-018": "Operations Runbook",
  "resource-019": "Sales Pipeline Dashboard",
  "resource-020": "Customer Contact Database",
};

export function resourceLabel(id: string): string {
  const name = DEMO_RESOURCES[id];
  return name ? `${name} (${id})` : id;
}