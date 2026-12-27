// <!-- AGENT: FRONTEND -->
import type { ReactNode } from 'react';
import { PublicHeader } from '@/components/landing/PublicHeader';

export default function PublicEventLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <main className="flex-1">{children}</main>
      <footer className="px-4 py-8 text-center text-sm text-muted-foreground">
        Harvest Generation Church · Powered by <span className="font-medium text-primary">HarvestGen People</span>
      </footer>
    </div>
  );
}
