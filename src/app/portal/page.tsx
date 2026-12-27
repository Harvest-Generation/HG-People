// <!-- AGENT: FRONTEND -->
import { PublicHeader } from '@/components/landing/PublicHeader';
import { cn } from '@/lib/utils';
import { redirect } from 'next/navigation';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { createPeoplePhotoSignedUrl } from '@/lib/people/photos';

export default async function PortalPage() {
  const sessionClient = await createClient();
  const {
    data: { user },
  } = await sessionClient.auth.getUser();
  if (!user) redirect('/login');

  await sessionClient.rpc('claim_person_profile');

  const serviceClient = createServiceClient();
  const { data: links } = await serviceClient
    .from('person_user_links')
    .select(`
      id,
      claimed_at,
      people!person_user_links_church_person_fk(id, church_id, first_name, last_name, email, phone, status, campus, photo_path, photo_url),
      churches(name)
    `)
    .eq('user_id', user.id)
    .order('claimed_at', { ascending: true });

  if (!links?.length) redirect('/claim-pending');

  return (
    <>
    <PublicHeader />
    <main className="px-4 py-8 sm:px-10 sm:py-12">
      <div className="mx-auto max-w-3xl space-y-6">
        <header>
          <div className="text-sm font-medium text-primary">
            Member portal
          </div>
          <h1 className="mt-1.5 text-[2rem] font-semibold tracking-[-0.026em] sm:text-4xl">
            Your profile
          </h1>
          <p className="mt-2 text-muted-foreground">
            This account can access only the church profile linked to your verified email.
          </p>
        </header>
        {await Promise.all(links.map(async (link) => {
          const person = Array.isArray(link.people) ? link.people[0] : link.people;
          const church = Array.isArray(link.churches) ? link.churches[0] : link.churches;
          const signedPhoto = person
            ? await createPeoplePhotoSignedUrl(person, person.church_id)
            : null;
          return (
            <section
              key={link.id}
              className="rounded-3xl bg-white p-5 sm:p-8 shadow-(--surface-shadow)"
            >
              <div className="text-sm font-medium text-primary">
                {church?.name || 'Your church'}
              </div>
              <div className="mt-3 flex items-center gap-4">
                <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-full bg-accent text-lg font-medium text-accent-foreground">
                  {signedPhoto?.signedUrl && person ? (
                    <img
                      src={signedPhoto.signedUrl}
                      alt={`${person.first_name} ${person.last_name}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <>
                      {person?.first_name?.[0]}
                      {person?.last_name?.[0]}
                    </>
                  )}
                </div>
                <h2 className="text-2xl font-semibold text-foreground">
                  {person?.first_name} {person?.last_name}
                </h2>
              </div>
              <dl className="mt-6 grid gap-x-8 gap-y-4 border-t pt-5 sm:grid-cols-2">
                {[
                  ['Email', person?.email],
                  ['Phone', person?.phone],
                  ['Campus', person?.campus],
                  ['Status', person?.status],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-sm text-muted-foreground">
                      {label}
                    </dt>
                    <dd className={cn('mt-0.5 font-medium [overflow-wrap:anywhere]', label === 'Status' && 'capitalize')}>
                      {value || 'Not provided'}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        }))}
      </div>
    </main>
    </>
  );
}
