// <!-- AGENT: FRONTEND -->
import Link from 'next/link';
import { PublicHeader } from '@/components/landing/PublicHeader';
import { buttonVariants } from '@/components/ui/button';
import { ArrowLeft } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
    <main className="grid flex-1 place-items-center px-4 py-10">
      <section className="w-full max-w-lg rounded-3xl bg-white px-6 py-10 text-center shadow-(--surface-shadow)">
        <div className="text-sm font-medium text-primary">
          404
        </div>
        <h1 className="mt-3 text-[1.75rem] font-semibold tracking-[-0.024em]">
          Page not found
        </h1>
        <p className="mt-3 leading-7 text-muted-foreground">
          The page may have moved, been removed, or belong to another church.
        </p>
        <Link
          href="/account"
          className={buttonVariants({ className: 'mt-7' })}
        >
          <ArrowLeft aria-hidden="true" />
          Return to People
        </Link>
      </section>
    </main>
    </div>
  );
}
