// <!-- AGENT: FRONTEND -->
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CalendarDays, MapPin, ShieldCheck } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { createServiceClient } from '@/lib/supabase/server';
import { RegistrationForm } from '@/components/events/RegistrationForm';
import type { Event } from '@/lib/types';
import { renderSafeMarkdown } from '@/lib/safe-markdown';
import { createRequestPerformanceTracker } from '@/lib/performance';

async function getEventBySlug(slug: string, trackerName = 'public-event') {
  const supabase = createServiceClient();
  const perf = createRequestPerformanceTracker(trackerName);
  const { data: event, error } = await perf.track(
    'event.by_slug',
    supabase
      .from('events')
      .select(`
        id,
        display_id,
        church_id,
        slug,
        name,
        description,
        cover_image_url,
        location,
        start_at,
        end_at,
        capacity,
        price,
        currency,
        payment_qr_url,
        payment_link,
        payment_instructions,
        status,
        target_workflow_id,
        created_at,
        updated_at
      `)
      .eq('slug', slug)
      .single()
  );
  perf.log();

  if (error || !event) return null;
  return event;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const event = await getEventBySlug(slug, 'public-event-metadata');
  return {
    title: event ? `${event.name} | HarvestGen` : 'Event not found',
    description: event?.description?.slice(0, 160),
    openGraph: {
      images: event?.cover_image_url ? [event.cover_image_url] : [],
    },
  };
}

export default async function PublicEventPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const event = await getEventBySlug(slug);

  if (!event || event.status === 'draft') {
    notFound();
  }

  const supabase = createServiceClient();
  const perf = createRequestPerformanceTracker('public-event-capacity');
  const { data: claimedSpots } = await perf.track(
    'event.claimed_spots',
    supabase.rpc('get_event_capacity_claimed_spots', {
      p_church_id: event.church_id,
      p_event_id: event.id,
    })
  );
  perf.log();

  const spotsRemaining = event.capacity
    ? Math.max(0, event.capacity - (claimedSpots || 0))
    : null;
  const isFull = spotsRemaining === 0;

  return (
    <div className="mx-auto max-w-6xl px-4 pt-4 pb-10 sm:px-8 sm:pt-8">
      {event.cover_image_url && (
        <img src={event.cover_image_url} alt="" className="mb-7 aspect-[16/9] w-full rounded-3xl bg-muted object-cover sm:mb-10 sm:aspect-[5/2]" />
      )}
      <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-12">
        <div className="min-w-0 lg:pt-4">
          <p className="text-sm font-medium text-primary">Harvest Generation Church</p>
          <h1 className="mt-2 text-[clamp(2.25rem,7vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.03em] text-balance [overflow-wrap:anywhere]">
            {event.name}
          </h1>
          <dl className="mt-6 space-y-4">
            <div className="flex items-start gap-3">
              <dt className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
                <CalendarDays size={18} aria-hidden="true" /><span className="sr-only">Date and time</span>
              </dt>
              <dd className="min-w-0 self-center font-medium">
                {format(new Date(event.start_at), 'EEEE, d MMMM yyyy · h:mm a')}
                {event.end_at && ` – ${format(new Date(event.end_at), 'h:mm a')}`}
              </dd>
            </div>
            <div className="flex items-start gap-3">
              <dt className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
                <MapPin size={18} aria-hidden="true" /><span className="sr-only">Location</span>
              </dt>
              <dd className="min-w-0 self-center font-medium [overflow-wrap:anywhere]">{event.location || 'Location to be confirmed'}</dd>
            </div>
          </dl>

          {event.status !== 'closed' && !isFull && (
            <a href="#registration" className={buttonVariants({ size: 'lg', className: 'mt-6 w-full lg:hidden' })}>
              Go to registration
            </a>
          )}
          {event.status === 'closed' && (
            <p className="mt-6 rounded-2xl bg-muted px-4 py-3 text-sm font-medium">Registration for this event is now closed.</p>
          )}

          <section aria-labelledby="about-event" className="mt-8 border-t pt-7">
            <h2 id="about-event" className="mb-3 text-xl font-semibold">About this event</h2>
            {event.description ? (
              <div
                className="hg-prose text-slate-700"
                dangerouslySetInnerHTML={{
                  __html: renderSafeMarkdown(event.description),
                }}
              />
            ) : (
              <p className="text-muted-foreground">More event information will be shared soon.</p>
            )}
          </section>
        </div>

        <aside id="registration" aria-label="Registration" className="scroll-mt-20 rounded-3xl bg-white shadow-(--surface-shadow) lg:sticky lg:top-24">
          <div className="flex items-end justify-between gap-4 border-b p-5 sm:px-7 sm:py-6">
            <div>
              <h2 className="text-sm text-muted-foreground">Registration</h2>
              <p className="mt-1 font-heading text-3xl font-semibold tracking-[-0.024em]">
                {event.price > 0 ? `RM ${event.price.toFixed(2)}` : 'Free'}
              </p>
            </div>
            {spotsRemaining !== null && (
              <p className={cn('rounded-full px-3 py-1 text-sm font-medium', isFull ? 'bg-red-100 text-red-700' : 'bg-accent text-accent-foreground')}>
                {isFull ? 'Fully booked' : `${spotsRemaining} left`}
              </p>
            )}
          </div>
          <div className="p-5 sm:p-7">
            {event.status === 'closed' ? (
              <p className="py-6 text-center text-sm font-medium text-muted-foreground">Registration is closed</p>
            ) : isFull ? (
              <p className="py-6 text-center text-sm font-medium text-destructive">This event is fully booked</p>
            ) : (
              <>
                <RegistrationForm event={event as Event} spotsRemaining={spotsRemaining} />
                <p className="mt-4 flex items-start gap-2 text-sm text-muted-foreground">
                  <ShieldCheck size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
                  Your details go straight to the church team, and we confirm by email.
                </p>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
