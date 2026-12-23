// The sidebar. One item per line. Items with ready: false show greyed out as "soon".

export interface NavItem {
  href: string;
  label: string;
  adminOnly?: boolean;
  ready: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Overview", ready: true },
  { href: "/requests/new", label: "New request", ready: true },
  { href: "/approvals", label: "Escalation center", ready: true },
  { href: "/audit", label: "Audit log", adminOnly: true, ready: true },
  { href: "/console", label: "Governance console", ready: true },
  { href: "/lifecycle", label: "Workflow lifecycle", ready: true },
  { href: "/explain", label: "Explainability center", ready: true },
  { href: "/security", label: "Security & anomalies", adminOnly: true, ready: true },
  { href: "/agents", label: "Agent monitoring", adminOnly: true, ready: true },
  { href: "/policy", label: "Policy Q&A", ready: true },
  { href: "/policy/library", label: "Policy library", adminOnly: true, ready: true },
  { href: "/system", label: "System health", adminOnly: true, ready: true },
  { href: "/admin/people", label: "People", adminOnly: true, ready: true },
  { href: "/admin/resources", label: "Resources", adminOnly: true, ready: true },
  { href: "/admin/activity", label: "Admin activity", adminOnly: true, ready: true },
  { href: "/settings", label: "Settings", ready: true },
];