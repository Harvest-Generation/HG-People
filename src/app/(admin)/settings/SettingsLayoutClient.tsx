'use client';

// <!-- AGENT: FRONTEND -->
import { ReactNode, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

type SettingsNavItem = {
  name: string;
  href: string;
};

export function SettingsLayoutClient({
  children,
  navItems,
}: {
  children: ReactNode;
  navItems: SettingsNavItem[];
}) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);

  // On a phone the row scrolls sideways, so bring the current tab into view.
  useEffect(() => {
    const nav = navRef.current;
    const tab = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && tab) nav.scrollLeft = tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
  }, [pathname]);

  return (
    <div className="min-w-0">
      <nav ref={navRef} aria-label="Settings" className="relative workspace-tabs workspace-settings-tabs">
        {navItems.map((item) => {
          const isActive =
            pathname === item.href ||
            (item.href !== '/settings' && pathname.startsWith(`${item.href}/`));
          return (
            <Link key={item.href} href={item.href} aria-current={isActive ? 'page' : undefined}>
              {item.name}
            </Link>
          );
        })}
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
