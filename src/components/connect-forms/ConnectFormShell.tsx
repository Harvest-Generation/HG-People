// <!-- AGENT: FRONTEND -->
import { ShieldCheck } from 'lucide-react';
import { PublicHeader } from '@/components/landing/PublicHeader';
import { PublicConnectForm } from '@/components/connect-forms/PublicConnectForm';
import type { ResolvedConnectForm } from '@/lib/connectFormResolver';

interface ConnectFormShellProps {
  form: ResolvedConnectForm;
  submitPath: string;
}

export function ConnectFormShell({ form, submitPath }: ConnectFormShellProps) {
  return (
    <div className="min-h-dvh">
      <PublicHeader />
      <main>

      <div className="mx-auto grid max-w-5xl gap-7 px-4 py-8 sm:px-8 sm:py-16 lg:grid-cols-[1fr_440px] lg:items-start">
        <section>
          <div className="text-sm font-medium text-primary">
            Stay connected
          </div>
          <h1 className="mt-2 max-w-2xl text-[2.25rem] font-semibold leading-[1.08] tracking-[-0.028em] text-balance sm:text-5xl">
            {form.title}
          </h1>
          {form.description && (
            <p className="mt-5 max-w-2xl text-base leading-7 text-slate-600">
              {form.description}
            </p>
          )}
          <div className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
            Your details are sent securely to the church team.
          </div>
        </section>

        <section
          aria-labelledby="connect-details-heading"
          className="rounded-3xl bg-white p-5 sm:p-7 shadow-(--surface-shadow)"
        >
          <h2 id="connect-details-heading" className="text-xl font-semibold text-foreground">
            Your details
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Fields marked required must be completed.</p>
          <PublicConnectForm submitPath={submitPath} title={form.title} />
        </section>
      </div>
      </main>
    </div>
  );
}
