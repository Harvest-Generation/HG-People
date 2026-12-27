// <!-- AGENT: FRONTEND -->
import Link from 'next/link';

const TABS = [
  { key: 'page', label: 'Page', href: '/settings/hg-link' },
  { key: 'forms', label: 'Forms', href: '/settings/hg-link/forms' },
  { key: 'submissions', label: 'Submissions', href: '/settings/hg-link/submissions' },
] as const;

interface HgLinkTabsProps {
  active: (typeof TABS)[number]['key'];
  /** Hide tabs the current role cannot open. */
  showEditorTabs: boolean;
}

export function HgLinkTabs({ active, showEditorTabs }: HgLinkTabsProps) {
  const tabs = showEditorTabs ? TABS : TABS.filter((t) => t.key === 'submissions');
  return (
    <nav aria-label="HG Link" className="workspace-tabs">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === active ? 'page' : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
