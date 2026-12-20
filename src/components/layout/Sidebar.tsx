'use client';

// <!-- AGENT: FRONTEND -->
import { useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  CalendarDays, ChevronLeft, ChevronRight, Code2, DoorOpen, GitBranch, LayoutDashboard,
  LayoutList, LogOut, Menu, MoreHorizontal, Network, Settings, Users, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TenantRole } from '@/lib/tenant-context';
import { startNavigationProgress } from '@/lib/navigation-progress';
import { Brand } from '@/components/landing/Brand';

const primaryNav = [
  { label: 'Overview', href: '/dashboard', icon: LayoutDashboard },
  { label: 'People', href: '/people', icon: Users },
  { label: 'Follow-ups', href: '/workflows', icon: GitBranch },
  { label: 'Events', href: '/events', icon: CalendarDays },
  { label: 'Lists', href: '/lists', icon: LayoutList },
  { label: 'Rooms', href: '/bookings', icon: DoorOpen },
];

const administrationNav = [
  { label: 'Settings', href: '/settings', icon: Settings },
  { label: 'Developer', href: '/developer', icon: Code2 },
  { label: 'Platform', href: '/platform', icon: Network },
];

type Account = { userEmail: string; role: TenantRole; isPlatformAdmin: boolean };

function SidebarContents({ account, collapsed = false, close }: {
  account: Account; collapsed?: boolean; close?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { userEmail, role, isPlatformAdmin } = account;
  const canAccessDeveloperTools = isPlatformAdmin || role === 'owner' || role === 'admin';
  const adminNav = administrationNav.filter(({ href }) =>
    href === '/platform' ? isPlatformAdmin : canAccessDeveloperTools);

  async function handleSignOut() {
    const { createBrowserClient } = await import('@supabase/ssr');
    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );
    await supabase.auth.signOut();
    close?.();
    startNavigationProgress();
    router.push('/login');
  }

  function renderLinks(items: typeof primaryNav) {
    return items.map(({ label, href, icon: Icon }) => {
      const active = pathname === href || pathname.startsWith(`${href}/`);
      return (
        <Link key={href} href={href} onNavigate={close}
          aria-current={active ? 'page' : undefined}
          title={collapsed ? label : undefined}
          className={cn('flex min-h-11 items-center gap-3 rounded-[10px] px-3 transition-colors',
            active ? 'bg-accent text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            collapsed && 'justify-center px-0')}>
          <Icon size={18} aria-hidden="true" className="shrink-0" />
          <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
        </Link>
      );
    });
  }

  return (
    <>
      <div className={cn('flex min-h-20 shrink-0 items-center gap-2 px-4', collapsed && 'justify-center px-0')}>
        <Link href="/dashboard" onNavigate={close} className="flex min-w-0 items-center gap-3 rounded-md" aria-label="Harvest Generation People">
          {collapsed
            ? <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent text-sm font-medium">HG</span>
            : <Brand dark className="[&>span:first-child]:text-[15px] [&>span:last-child]:text-[13px] xl:[&>span:first-child]:text-base" />}
        </Link>
        {close && <button type="button" aria-label="Close navigation" className="workspace-button workspace-icon-button ml-auto size-11 p-0" onClick={close}><X size={18} /></button>}
      </div>
      <nav aria-label="Main navigation" className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <p className={collapsed ? 'sr-only' : 'mb-2 px-3 text-xs text-muted-foreground'}>Workspace</p>
        <div className="space-y-1">{renderLinks(primaryNav)}</div>
        {!!adminNav.length && (
          <div className="mt-6">
            <p className={collapsed ? 'sr-only' : 'mb-2 px-3 text-xs text-muted-foreground'}>Admin</p>
            <div className="space-y-1">{renderLinks(adminNav)}</div>
          </div>
        )}
      </nav>
      <div className={cn('flex shrink-0 items-center gap-2 border-t p-3', collapsed && 'flex-col')}>
        {!collapsed && <>
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-xs font-medium text-primary">{userEmail[0]?.toUpperCase()}</span>
          <div className="min-w-0 flex-1">
            <p title={userEmail} className="truncate text-xs font-medium">{userEmail}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Church workspace</p>
          </div>
        </>}
        <button type="button" onClick={handleSignOut} aria-label="Sign out" title="Sign out" className="workspace-link workspace-icon-button size-11 shrink-0 p-0">
          <LogOut size={16} />
        </button>
      </div>
    </>
  );
}

export function Sidebar(account: Account) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <aside className={cn('workspace-sidebar sticky top-0 hidden h-dvh shrink-0 flex-col md:flex', collapsed ? 'w-[4.5rem]' : 'w-56 xl:w-60')}>
      <SidebarContents account={account} collapsed={collapsed} />
      <div className="flex shrink-0 justify-center border-t px-2">
        <button type="button" className="workspace-link" aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </div>
    </aside>
  );
}

export function WorkspaceTopbar(account: Account) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const section = [...primaryNav, ...administrationNav].find(({ href }) =>
    pathname === href || pathname.startsWith(`${href}/`));
  const close = () => dialog.current?.close();
  return (
    <header className="flex min-h-16 items-center gap-3 border-b bg-card px-[var(--workspace-gutter)] md:min-h-[4.75rem]">
      <button type="button" className="workspace-button workspace-icon-button workspace-mobile-menu size-11" aria-label="Open navigation" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <Menu size={18} />
      </button>
      <span className="hidden text-xs text-muted-foreground md:inline">Workspace <span aria-hidden="true" className="ms-2">/</span></span>
      <span className="text-[15px] font-medium">{section?.label ?? 'People'}</span>
      <nav aria-label="Quick navigation" className="workspace-tabbar">
        {primaryNav.slice(0, 4).map(({ label, href, icon: Icon }) => (
          <Link key={href} href={href} aria-current={section?.href === href ? 'page' : undefined}>
            <Icon size={22} strokeWidth={1.8} aria-hidden="true" />{label}
          </Link>
        ))}
        <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
          <MoreHorizontal size={22} strokeWidth={1.8} aria-hidden="true" />More
        </button>
      </nav>
      <dialog ref={dialog} className="workspace-dialog workspace-sidebar" data-side="left" aria-label="Workspace navigation"
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        <div className="flex min-h-full flex-col">
          <SidebarContents account={account} close={close} />
        </div>
      </dialog>
    </header>
  );
}
