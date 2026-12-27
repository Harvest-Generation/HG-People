'use client';

// <!-- AGENT: FRONTEND -->
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function AdminError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="grid min-h-[60vh] place-items-center p-6">
      <section className="w-full max-w-lg rounded-3xl bg-white px-6 py-10 text-center shadow-(--surface-shadow)">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-amber-100 text-amber-700">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h1 className="mt-5 text-2xl font-semibold text-foreground">
          This page could not be loaded
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Retry the request. If it continues, return to the dashboard and check
          your access to this church.
        </p>
        <Button
          onClick={reset} className="mt-6"
        >
          <RefreshCw className="h-4 w-4" />
          Try again
        </Button>
      </section>
    </div>
  );
}
