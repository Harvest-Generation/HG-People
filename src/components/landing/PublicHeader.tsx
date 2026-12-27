// <!-- AGENT: FRONTEND -->
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from './Brand';

/** The frosted bar on every public page outside HG Link. */
export function PublicHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="hg-chrome sticky top-0 z-40 border-b border-border/70">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-8">
        <Link href="/" aria-label="Harvest Generation People, home" className="inline-flex min-h-11 items-center"><Brand /></Link>
        {children}
      </div>
    </header>
  );
}
