// <!-- AGENT: FRONTEND -->
import Link from 'next/link';
import { PublicHeader } from '@/components/landing/PublicHeader';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { resolveAuthenticatedHome } from '@/lib/platform-auth';

export default async function ClaimPendingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data } = await supabase.rpc('claim_person_profile');
  const result = Array.isArray(data) ? data[0] : data;
  if (result?.claim_status === 'claimed') redirect('/portal');

  const copy =
    result?.claim_status === 'approval_required'
      ? {
          title: 'Approval requested',
          body: 'Your verified email matched a profile that requires church administrator approval.',
        }
      : result?.claim_status === 'already_claimed'
        ? {
            title: 'Profile already linked',
            body: 'This church profile is already connected to another account. Contact your church administrator.',
          }
        : {
            title: 'No imported profile found',
            body: 'Ask your church administrator to import or update your profile using this verified email.',
          };

  const home = await resolveAuthenticatedHome(user.id);
  if (home !== '/claim-pending') redirect(home);

  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
    <main className="grid flex-1 place-items-center px-4 py-10">
      <section className="w-full max-w-lg rounded-3xl bg-white px-6 py-10 text-center shadow-(--surface-shadow)">
        <div className="text-sm font-medium text-primary">
          Account verification
        </div>
        <h1 className="mt-3 text-[1.75rem] font-semibold tracking-[-0.024em]">
          {copy.title}
        </h1>
        <p className="mt-4 leading-7 text-slate-600">{copy.body}</p>
        <p className="mt-3 text-sm font-semibold text-foreground">{user.email}</p>
        <Link
          href="/login"
          className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'mt-7')}
        >
          Return to sign in
        </Link>
      </section>
    </main>
    </div>
  );
}
