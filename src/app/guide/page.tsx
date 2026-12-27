import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { PublicHeader } from '@/components/landing/PublicHeader';

export default function GuidePage() {
  return (
    <div className="min-h-dvh bg-background flex flex-col selection:bg-primary/20">
      <PublicHeader>
        <div className="flex items-center gap-1">
          <Link href="/login" className={buttonVariants({ variant: 'ghost', className: 'max-sm:hidden' })}>Sign in</Link>
          <Link href="/signup" className={buttonVariants({ className: 'px-3.5 sm:px-5' })}>Get Started</Link>
        </div>
      </PublicHeader>

      <main className="flex-1 py-10 sm:py-16">
        <div className="mx-auto max-w-3xl px-4">
          
          {/* Guide Header */}
          <div className="mb-8 sm:mb-12">
            <h1 className="mb-3 text-[2.25rem] font-semibold leading-[1.08] tracking-[-0.028em] sm:text-5xl">How to Use People CRM</h1>
            <p className="text-lg text-muted-foreground">
              A quick and easy guide to getting started with managing your congregation.
            </p>
          </div>

          <div className="space-y-5">
            {/* Step 1 */}
            <section className="rounded-3xl bg-card p-5 sm:p-8 shadow-(--surface-shadow)">
              <div className="mb-4 flex items-center gap-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-full bg-accent font-medium text-accent-foreground">
                  1
                </div>
                <h2 className="text-xl font-semibold">
                  Getting Started
                </h2>
              </div>
              <div className="hg-prose text-slate-600">
                <p>The first thing you&apos;ll need to do is create an account and sign in to access your dashboard.</p>
                <ul>
                  <li>Click <strong>Get Started</strong> on the top right to create your administrative account.</li>
                  <li>Once logged in, you will be taken to the main <strong>People</strong> directory.</li>
                  <li>Here, you can see everyone associated with your church, including members and visitors.</li>
                </ul>
              </div>
            </section>

            {/* Step 2 */}
            <section className="rounded-3xl bg-card p-5 sm:p-8 shadow-(--surface-shadow)">
              <div className="mb-4 flex items-center gap-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-full bg-accent font-medium text-accent-foreground">
                  2
                </div>
                <h2 className="text-xl font-semibold">
                  Managing People
                </h2>
              </div>
              <div className="hg-prose text-slate-600">
                <p>Adding and editing members is incredibly fast and intuitive.</p>
                <ul>
                  <li>To add a new person, click the <strong>Add Person</strong> button on the top right of the dashboard.</li>
                  <li>You can enter their basic information (Name, Email, Phone) as well as their <strong>Campus</strong> and <strong>Status</strong> (Active, Visitor, Inactive).</li>
                  <li>Clicking on any person in the table will open their detailed profile where you can view tags, notes, and connected household data.</li>
                </ul>
              </div>
            </section>

            {/* Step 3 */}
            <section className="rounded-3xl bg-card p-5 sm:p-8 shadow-(--surface-shadow)">
              <div className="mb-4 flex items-center gap-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-full bg-accent font-medium text-accent-foreground">
                  3
                </div>
                <h2 className="text-xl font-semibold">
                  Multi-Tenant Configuration
                </h2>
              </div>
              <div className="hg-prose text-slate-600">
                <p>People CRM is built for absolute privacy across different organizations.</p>
                <ul>
                  <li>All your data is isolated using <strong>Row-Level Security</strong> (RLS) in Supabase.</li>
                  <li>This means your API keys and dashboard views are strictly bound to your specific church tenant.</li>
                  <li>In the future, you will be able to manage API keys for external applications (like POS systems) directly from the Settings panel.</li>
                </ul>
              </div>
            </section>

          </div>
          
          <div className="mt-12 text-center">
            <h3 className="text-2xl font-semibold text-foreground mb-6">Ready to jump in?</h3>
            <Link href="/signup" className={buttonVariants({ size: 'lg' })}>Create your account</Link>
          </div>

        </div>
      </main>

      <footer className="border-t border-border bg-card py-8 mt-auto">
        <div className="container mx-auto px-4 text-center">
          <p className="text-sm text-muted-foreground">
            © {new Date().getFullYear()} Harvest Generation Church. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
