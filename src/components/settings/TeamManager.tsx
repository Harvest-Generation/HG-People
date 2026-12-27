'use client';

// <!-- AGENT: FRONTEND -->
import { PageHeader } from '@/components/workspace/Workspace';
import { UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { TenantRole } from '@/lib/tenant-context';
import type {
  ClaimRequestSummary,
  InvitationSummary,
  TeamMemberSummary,
} from '@/lib/team';

import { useTeamManager } from '@/hooks/useTeamManager';
import { TeamMembersList } from './team-manager/TeamMembersList';
import { PendingInvitations } from './team-manager/PendingInvitations';
import { ClaimRequestsList } from './team-manager/ClaimRequestsList';
import { InvitationHistory } from './team-manager/InvitationHistory';
import { TeamManagerDialogs } from './team-manager/TeamManagerDialogs';

export function TeamManager({
  churchName,
  currentRole,
  currentIsPlatformAdmin,
  initialMembers,
  initialInvitations,
  initialClaimRequests,
  now,
}: {
  churchName: string;
  currentRole: TenantRole;
  currentIsPlatformAdmin: boolean;
  initialMembers: TeamMemberSummary[];
  initialInvitations: InvitationSummary[];
  initialClaimRequests: ClaimRequestSummary[];
  now: string;
}) {
  const {
    claimRequests,
    isInviteOpen,
    setIsInviteOpen,
    resendPromptId,
    setResendPromptId,
    isSaving,
    busyInvitationId,
    busyClaimId,
    email,
    setEmail,
    role,
    setRole,
    expiresInDays,
    setExpiresInDays,
    createdInvitation,
    setCreatedInvitation,
    pendingInvitations,
    historyInvitations,
    handleInvite,
    revokeInvitation,
    resendInvitation,
    reviewClaim,
  } = useTeamManager(initialInvitations, initialClaimRequests, now);

  return (
    <div>
      <PageHeader title="Team &amp; invitations" description={`Who can sign in to ${churchName}, and what they can do.`}
        actions={<Button onClick={() => setIsInviteOpen(true)}><UserPlus className="h-4 w-4" /> Invite teammate</Button>} />

      <dl className="workspace-panel workspace-metrics workspace-metrics-three" aria-label="Team totals">
        <div><dt>Team members</dt><dd>{initialMembers.length}</dd></div>
        <div><dt>Pending invites</dt><dd>{pendingInvitations.length}</dd></div>
        <div><dt>Your role</dt><dd className="text-[1.375rem]! capitalize">{currentRole.replaceAll('_', ' ')}</dd></div>
      </dl>

      <div className="space-y-5">
      <TeamMembersList members={initialMembers} />

      <PendingInvitations
        pendingInvitations={pendingInvitations}
        currentIsPlatformAdmin={currentIsPlatformAdmin}
        busyInvitationId={busyInvitationId}
        resendInvitation={resendInvitation}
        revokeInvitation={revokeInvitation}
      />

      <ClaimRequestsList
        claimRequests={claimRequests}
        busyClaimId={busyClaimId}
        reviewClaim={reviewClaim}
      />

      <InvitationHistory historyInvitations={historyInvitations} />
      </div>

      <TeamManagerDialogs
        isInviteOpen={isInviteOpen}
        setIsInviteOpen={setIsInviteOpen}
        resendPromptId={resendPromptId}
        setResendPromptId={setResendPromptId}
        isSaving={isSaving}
        email={email}
        setEmail={setEmail}
        role={role}
        setRole={setRole}
        expiresInDays={expiresInDays}
        setExpiresInDays={setExpiresInDays}
        createdInvitation={createdInvitation}
        setCreatedInvitation={setCreatedInvitation}
        currentRole={currentRole}
        handleInvite={handleInvite}
        resendInvitation={resendInvitation}
      />
    </div>
  );
}
