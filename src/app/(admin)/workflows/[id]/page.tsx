// <!-- AGENT: FRONTEND -->
import { createServiceClient } from '@/lib/supabase/server';
import { PageHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { KanbanBoard } from '@/components/workflows/KanbanBoard';
import { notFound } from 'next/navigation';
import { requireTenantContext } from '@/lib/tenant-context';
import type {
  Workflow,
  WorkflowAdminUser,
  WorkflowBoardCard,
  WorkflowStep,
} from '@/lib/types';
import { applyDisplayOrDatabaseIdFilter } from '@/lib/display-ids';
import { addSignedPhotoUrls } from '@/lib/people/photos';

export const metadata = {
  title: 'Workflow Board | People',
};

export default async function WorkflowDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { churchId } = await requireTenantContext();
  const supabase = createServiceClient();
  const { id } = await params;

  const workflowQuery = supabase
    .from('workflows')
    .select('*')
    .eq('church_id', churchId);

  const { data: workflow } = await applyDisplayOrDatabaseIdFilter(workflowQuery, id)
    .single();

  if (!workflow) {
    notFound();
  }

  const [stepsRes, cardsRes, usersRes] = await Promise.all([
    supabase
      .from('workflow_steps')
      .select('*')
      .eq('workflow_id', workflow.id)
      .order('position', { ascending: true }),
    supabase
      .from('workflow_cards')
      .select(`
        *,
        people:people!workflow_cards_church_person_fk(id, display_id, first_name, last_name, status, created_at, photo_url, photo_path)
      `)
      .eq('workflow_id', workflow.id)
      .order('completed_at', { ascending: false, nullsFirst: true })
      .limit(500),
    // Memberships are the authoritative tenant access source.
    supabase
      .from('church_memberships')
      .select('user_id, role')
      .eq('church_id', churchId)
      .in('role', ['owner', 'admin']),
  ]);

  const steps = stepsRes.data;
  const cardsData = cardsRes.data;
  const users = usersRes.data;

  const workflowCards = (cardsData || []) as unknown as WorkflowBoardCard[];
  const peopleWithSignedPhotos = await addSignedPhotoUrls(
    workflowCards.map((card) => card.people),
    churchId
  );
  const signedByPersonId = new Map(
    peopleWithSignedPhotos.map((person) => [person.id, person])
  );
  const cardsWithSignedPhotos = workflowCards.map((card) => ({
    ...card,
    people: signedByPersonId.get(card.people.id) ?? card.people,
  }));

  return (
    <WorkspacePage>
      <PageHeader title={workflow.name} back={{ href: '/workflows?view=boards', label: 'Workflow boards' }} />
      <KanbanBoard
        workflow={workflow as Workflow}
        initialSteps={(steps || []) as WorkflowStep[]}
        initialCards={cardsWithSignedPhotos}
        users={(users || []) as WorkflowAdminUser[]}
      />
    </WorkspacePage>
  );
}
