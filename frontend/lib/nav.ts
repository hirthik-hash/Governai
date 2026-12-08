// The sidebar. One item per line so later days can flip `ready` with a one-line edit.
// Items with ready: false show greyed out as "soon" until their page exists.

export interface NavItem {
  href: string;
  label: string;
  adminOnly?: boolean;
  ready: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Overview", ready: true },
  { href: "/requests/new", label: "New request", ready: false },
  { href: "/approvals", label: "Approvals", ready: false },
  { href: "/audit", label: "Audit log", ready: false },
  { href: "/policy", label: "Policy Q&A", ready: false },
  { href: "/policy/library", label: "Policy library", adminOnly: true, ready: false },
  { href: "/system", label: "System health", ready: false },
];