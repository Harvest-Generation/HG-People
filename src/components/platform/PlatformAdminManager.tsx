'use client';

// <!-- AGENT: FRONTEND -->
import { useState } from 'react';
import { Building2, Loader2, Plus, Settings2, UserRoundPlus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  InvitationResultDialog,
  type InvitationResult,
} from '@/components/settings/InvitationResultDialog';

export type PlatformChurch = {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  ownerCount: number;
};

export function PlatformAdminManager({
  initialChurches,
}: {
  initialChurches: PlatformChurch[];
}) {
  const [churches, setChurches] = useState(initialChurches);
  const [createOpen, setCreateOpen] = useState(false);
  const [ownerChurch, setOwnerChurch] = useState<PlatformChurch | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [invitation, setInvitation] = useState<InvitationResult | null>(null);

  const closeOwnerDialog = () => {
    if (saving) return;
    setOwnerChurch(null);
    setOwnerEmail('');
  };

  const createChurch = async () => {
    setSaving(true);
    try {
      const response = await fetch('/api/platform/churches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), slug: slug.trim() }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error || 'Unable to create church');
      }
      setChurches((current) => [
        ...current,
        {
          id: body.data.id,
          name: body.data.name,
          slug: body.data.slug,
          createdAt: body.data.created_at,
          ownerCount: 0,
        },
      ].sort((a, b) => a.name.localeCompare(b.name)));
      setCreateOpen(false);
      setName('');
      setSlug('');
      toast.success('Church created');
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to create church'
      );
    } finally {
      setSaving(false);
    }
  };

  const inviteOwner = async () => {
    const email = ownerEmail.trim();
    if (!ownerChurch || !email) return;

    setSaving(true);
    try {
      const response = await fetch('/api/platform/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          church_id: ownerChurch.id,
          email,
          expires_in_days: 7,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error || 'Unable to invite owner');
      }

      setOwnerChurch(null);
      setOwnerEmail('');
      setInvitation({
        email: body.data.invitation.email,
        inviteUrl: body.data.invite_url,
        emailSent: body.data.email_sent,
        emailError: body.data.email_error,
      });
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to invite owner'
      );
    } finally {
      setSaving(false);
    }
  };

  const manageChurch = async (churchId: string) => {
    const response = await fetch(`/api/platform/churches/${churchId}/select`, {
      method: 'POST',
    });
    if (!response.ok) {
      const body = await response.json();
      toast.error(body.error || 'Unable to select church');
      return;
    }
    window.location.assign('/dashboard');
  };

  return (
    <div className="min-h-dvh">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8 sm:py-12">
        <header className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <div className="text-sm font-medium text-primary">
              Platform administration
            </div>
            <h1 className="mt-1.5 text-[2rem] font-semibold tracking-[-0.026em] sm:text-4xl">
              Churches
            </h1>
            <p className="mt-2 text-muted-foreground">
              Create tenants, assign owners, and enter a church administration workspace.
            </p>
          </div>
          <Button
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-4 w-4" />
            Add church
          </Button>
        </header>

        <section className="grid gap-4 md:grid-cols-2">
          {churches.map((church) => (
            <article
              key={church.id}
              className="min-w-0 rounded-3xl bg-white p-5 shadow-(--surface-shadow) sm:p-6"
            >
              <div className="flex items-start gap-4">
                <div className="grid size-11 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700">
                  <Building2 className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-xl font-semibold text-foreground">{church.name}</h2>
                  <p className="mt-1 text-sm break-all text-muted-foreground">/{church.slug}</p>
                  <p className="mt-3 text-xs font-semibold text-muted-foreground">
                    {church.ownerCount} {church.ownerCount === 1 ? 'owner' : 'owners'}
                  </p>
                </div>
              </div>
              <div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-4">
                <Button
                  variant="outline"
                  onClick={() => setOwnerChurch(church)}
                >
                  <UserRoundPlus className="h-4 w-4" />
                  Invite owner
                </Button>
                <Button
                  onClick={() => manageChurch(church.id)}
                >
                  <Settings2 className="h-4 w-4" />
                  Manage
                </Button>
              </div>
            </article>
          ))}
        </section>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault();
              void createChurch();
            }}
          >
            <DialogHeader>
              <DialogTitle>Create church</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-3">
              <div>
                <label htmlFor="church-name" className="mb-2 block text-sm font-semibold text-slate-700">
                  Church name
                </label>
                <Input
                  id="church-name"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    if (!slug) {
                      setSlug(
                        event.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, '')
                      );
                    }
                  }}
                  placeholder="Harvest Generation Church"
                  required
                />
              </div>
              <div>
                <label htmlFor="church-slug" className="mb-2 block text-sm font-semibold text-slate-700">
                  URL slug
                </label>
                <Input
                  id="church-slug"
                  value={slug}
                  onChange={(event) => setSlug(event.target.value.toLowerCase())}
                  placeholder="harvest-generation"
                  pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                  required
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving || !name.trim() || !slug.trim()}
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Create
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {ownerChurch && (
        <Dialog open onOpenChange={(open) => !open && closeOwnerDialog()}>
          <DialogContent className="sm:max-w-lg">
            <form
              className="contents"
              onSubmit={(event) => {
                event.preventDefault();
                void inviteOwner();
              }}
            >
              <DialogHeader>
                <DialogTitle>
                  Invite owner to {ownerChurch.name}
                </DialogTitle>
              </DialogHeader>
              <div className="py-6">
                <label
                  htmlFor="owner-email"
                  className="mb-2 block text-sm font-semibold text-slate-700"
                >
                  Email address
                </label>
                <Input
                  id="owner-email"
                  type="email"
                  value={ownerEmail}
                  onChange={(event) => setOwnerEmail(event.target.value)}
                  placeholder="owner@example.com"
                  autoComplete="email"
                  required
                />
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={closeOwnerDialog}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving || !ownerEmail.trim()}
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Send owner invitation
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      <InvitationResultDialog
        invitation={invitation}
        onClose={() => setInvitation(null)}
      />
    </div>
  );
}
