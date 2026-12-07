// <!-- AGENT: FRONTEND -->
import Link from 'next/link';
import { CalendarDays, ChevronDown, Link2, SquareCheckBig, Users } from 'lucide-react';
import { Brand } from '@/components/landing/Brand';

const features = [
  { icon: Users, title: 'Keep everyone in one place', body: 'Every member, visitor and child with their family, notes and history on one profile.' },
  { icon: SquareCheckBig, title: 'Never miss a follow-up', body: 'New visitors land on your team’s list with a due date. You see what’s late at a glance.' },
  { icon: CalendarDays, title: 'Run events and sign-ups', body: 'Share a registration link, approve payments, and know who’s coming — guests included.' },
  { icon: Link2, title: 'One link for everything', body: 'HG Link gives your church a single page for connect cards, forms and events.' },
];

const steps = [
  ['Someone says hello', 'A visitor fills in a connect card, signs up for an event, or orders at the café.'],
  ['People finds or creates them', 'We match by email or phone, so the same person is never entered twice.'],
  ['Your team follows up', 'The right person gets a reminder, and every touchpoint is saved to their timeline.'],
];

const tools = [
  ['Shepherd', 'Classes and growth tracks'],
  ['Drip & Brew', 'Café visits and orders'],
  ['HG Link', 'Connect cards and public forms'],
];

const safety = [
  ['Invite only', 'Only people your admin invites can sign in.'],
  ['The right access for each role', 'Follow-up teams see their list; admins manage the rest.'],
  ['Each church kept separate', 'Your church’s data is never visible to another.'],
];

const faqs = [
  ['How do I get access?', 'Your church admin sends you an email invitation. Open it, set your password, and you’re in.'],
  ['I’m a visitor — where do I sign up?', 'Use your church’s HG Link page to fill in a connect card or register for an event. No account needed.'],
  ['Can I update my own details?', 'Yes — sign in to your portal to suggest changes. A staff member reviews them before they’re saved.'],
];

const preview = [
  ['MT', 'Call Mei Tan', 'Visitor care · 2 days overdue', 'Done', true],
  ['DR', 'Approve Daniel Raj', 'Youth Camp · 2 attending', 'Approve', false],
  ['SL', 'Welcome Sarah Lim', 'New visitor · via connect card', 'Open', false],
] as const;

const button = 'inline-flex min-h-12 items-center justify-center rounded-[10px] px-6 text-base font-medium transition-[background-color,filter,transform] active:scale-[.98]';
const primary = `${button} bg-[#047857] text-white hover:bg-[#065f46]`;
const secondary = `${button} border border-[#d5ddd6] bg-white text-[#0f1f17] hover:border-[#b7dcc8] hover:bg-[#f3f8f4]`;
const h2 = 'text-[clamp(26px,5vw,32px)] font-normal leading-tight tracking-[-0.02em]';
const section = 'mx-auto max-w-6xl px-5 sm:px-8';

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#fbfcf9] text-[#0f1f17] selection:bg-emerald-200">
      <header className="sticky top-0 z-50 border-b border-[#e3e8e2] bg-[#fbfcf9]/90 backdrop-blur-xl">
        <div className={`${section} flex h-[68px] items-center justify-between gap-4`}>
          <Link href="/" aria-label="Harvest Generation People, home"><Brand /></Link>
          <nav aria-label="Main" className="hidden items-center gap-7 md:flex">
            {[['#features', 'What it does'], ['#how', 'How it works'], ['#connect', 'Connected tools'], ['#faq', 'Questions']].map(([href, label]) => (
              <a key={href} href={href} className="text-[15px] text-[#3d4d44] hover:text-[#047857]">{label}</a>
            ))}
          </nav>
          <Link href="/login" className={`${primary} min-h-11 whitespace-nowrap px-4 text-[15px] sm:px-5`}>Team sign in</Link>
        </div>
      </header>

      <main>
        <section id="top" className={`${section} grid items-center gap-12 py-16 sm:py-24 lg:grid-cols-[1.05fr_.95fr]`}>
          <div className="hg-rise">
            <p className="text-[15px] text-[#047857]">For HarvestGen ministry teams</p>
            <h1 className="mt-3 text-[clamp(36px,7vw,50px)] font-normal leading-[1.08] tracking-[-0.03em]">
              Know your people.<br />{' '}<span className="text-[#047857]">Care with clarity.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-[#4a5a51]">
              One simple place to see everyone in your church, follow up with new visitors, and run events — so nobody slips through the cracks.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/login" className={primary}>Sign in to your team</Link>
              <a href="#how" className={secondary}>See how it works</a>
            </div>
            <p className="mt-5 text-sm text-[#5b6b62]">Access is by invitation from your church admin. Need one? Ask your ministry lead.</p>
          </div>

          <div aria-label="Preview of the People dashboard" role="img" className="hg-rise hg-d2 rounded-2xl border border-[#e3e8e2] bg-white p-5 shadow-[0_24px_48px_-32px_rgba(15,42,30,.35)]">
            <div className="flex items-baseline justify-between">
              <p className="text-lg font-semibold">Needs you today</p>
              <p className="text-sm text-[#5b6b62]">3 items</p>
            </div>
            <div className="mt-3 divide-y divide-[#eef1ed]">
              {preview.map(([initials, title, meta, action, late]) => (
                <div key={title} className="flex items-center gap-3 py-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#d9f2e5] text-sm font-medium text-[#065f46]">{initials}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{title}</p>
                    <p className={`text-sm ${late ? 'text-[#9a3412]' : 'text-[#5b6b62]'}`}>{meta}</p>
                  </div>
                  <span className="rounded-lg border border-[#b7dcc8] px-3 py-1.5 text-sm font-medium text-[#065f46]">{action}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="features" className="scroll-mt-20 border-y border-[#e3e8e2] bg-white py-16 sm:py-20">
          <div className={section}>
            <h2 className={h2}>Everything your team does, in plain sight</h2>
            <p className="mt-3 text-lg text-[#4a5a51]">Four jobs, one place. No spreadsheets to merge, no messages to chase.</p>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {features.map(({ icon: Icon, title, body }) => (
                <div key={title} className="hg-lift hg-reveal rounded-2xl border border-[#e3e8e2] bg-[#fbfcf9] p-6">
                  <Icon size={28} strokeWidth={1.8} className="text-[#047857]" aria-hidden="true" />
                  <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                  <p className="mt-2 leading-7 text-[#4a5a51]">{body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="how" className={`${section} scroll-mt-20 py-16 sm:py-20`}>
          <h2 className={h2}>How it works</h2>
          <p className="mt-3 text-lg text-[#4a5a51]">From first hello to a real connection, in three steps.</p>
          <ol className="mt-10 grid gap-4 md:grid-cols-3">
            {steps.map(([title, body], i) => (
              <li key={title} className="hg-lift hg-reveal rounded-2xl border border-[#e3e8e2] bg-white p-6">
                <span className="grid size-9 place-items-center rounded-full bg-[#d9f2e5] font-medium text-[#065f46]">{i + 1}</span>
                <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                <p className="mt-2 leading-7 text-[#4a5a51]">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="connect" className="scroll-mt-20 bg-[#0f2a1e] py-16 text-white sm:py-20">
          <div className={`${section} grid gap-10 lg:grid-cols-2 lg:items-center`}>
            <div>
              <h2 className={h2}>Works with the tools your church already uses</h2>
              <p className="mt-3 text-lg leading-8 text-[#c9dfd2]">People is the shared address book. Your other systems check in with it, so a name updated once is updated everywhere.</p>
            </div>
            <ul className="grid gap-3">
              {tools.map(([name, body]) => (
                <li key={name} className="hg-reveal flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-[#2b4f3e] bg-[#17382a] px-5 py-4">
                  <strong className="text-lg font-semibold">{name}</strong>
                  <span className="text-[#c9dfd2]">{body}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className={`${section} py-16 sm:py-20`}>
          <h2 className={h2}>Safe with people’s details</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {safety.map(([title, body]) => (
              <p key={title} className="leading-7 text-[#4a5a51]">
                <strong className="mb-1 block text-lg font-semibold text-[#0f1f17]">{title}</strong>{body}
              </p>
            ))}
          </div>
        </section>

        <section id="faq" className={`${section} scroll-mt-20 pb-16 sm:pb-20`}>
          <h2 className={h2}>Questions</h2>
          <div className="mt-6 max-w-3xl divide-y divide-[#e3e8e2] border-y border-[#e3e8e2]">
            {faqs.map(([q, a]) => (
              <details key={q} className="group">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 text-lg font-medium [&::-webkit-details-marker]:hidden">
                  {q}<ChevronDown size={20} aria-hidden="true" className="shrink-0 text-[#3d4d44] transition-transform group-open:rotate-180" />
                </summary>
                <p className="pb-5 leading-7 text-[#4a5a51]">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className={`${section} pb-16 sm:pb-20`}>
          <div className="flex flex-col items-start justify-between gap-6 rounded-2xl bg-[#e4f3ea] p-8 sm:flex-row sm:items-center sm:p-10">
            <div>
              <h2 className={h2}>Ready when your team is.</h2>
              <p className="mt-2 text-lg text-[#3d4d44]">Sign in to see who needs care today.</p>
            </div>
            <Link href="/login" className={primary}>Team sign in</Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#e3e8e2]">
        <div className={`${section} flex flex-col justify-between gap-3 py-8 text-sm text-[#5b6b62] sm:flex-row`}>
          <p>© Harvest Generation Church</p>
          <p className="flex gap-5">
            <Link href="/guide" className="hover:text-[#047857]">Product guide</Link>
            <a href="#faq" className="hover:text-[#047857]">Help</a>
            <a href="#top" className="hover:text-[#047857]">Back to top</a>
          </p>
        </div>
      </footer>
    </div>
  );
}
