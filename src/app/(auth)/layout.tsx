import React from 'react';
import Link from 'next/link';
import { Check, Users } from 'lucide-react';
import { Brand } from '@/components/landing/Brand';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[0.9fr_1.1fr]">
      <div className="relative hidden overflow-hidden bg-emerald-950 p-12 text-white lg:flex lg:flex-col">
        <div className="landing-grid absolute inset-0 opacity-10" />
        <div className="absolute -bottom-32 -left-24 h-96 w-96 rounded-full bg-emerald-400/15 blur-3xl" />
        <Link href="/" aria-label="Harvest Generation People, home" className="relative">
          <Brand dark />
        </Link>
        <div className="relative my-auto max-w-lg">
          <Users className="mb-8 h-10 w-10 text-emerald-300" />
          <h1 className="text-balance text-[2.75rem] font-semibold leading-[1.08] tracking-[-0.028em]">
            One place to know and care for your people.
          </h1>
          <p className="mt-6 text-lg leading-8 text-emerald-50/75">
            Profiles, follow-up, events, and connected ministry systems—all in
            one secure church workspace.
          </p>
          <div className="mt-9 space-y-4">
            {[
              'A shared source of truth for every ministry',
              'Clear follow-up ownership and next steps',
              'Secure, invite-only access for your team',
            ].map((item) => (
              <div key={item} className="flex items-center gap-3 text-[15px] text-emerald-50/85">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
                  <Check className="h-3.5 w-3.5" />
                </span>
                {item}
              </div>
            ))}
          </div>
        </div>
        <div className="relative text-xs text-emerald-100/65">
          Harvest Generation Church · People OS
        </div>
      </div>

      <div className="flex min-h-screen flex-col">
        <div className="flex h-16 items-center px-4 sm:px-8 lg:hidden">
          <Link href="/" aria-label="Harvest Generation People, home" className="inline-flex min-h-11 items-center">
            <Brand />
          </Link>
        </div>
        <div className="flex flex-1 items-start justify-center px-4 pt-4 pb-10 sm:items-center sm:px-10">
          {children}
        </div>
      </div>
    </div>
  );
}
