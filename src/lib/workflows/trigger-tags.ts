import { createServiceClient } from '@/lib/supabase/server';
import { churchDatePlusDays } from '@/lib/church-time';

/**
 * Triggers workflow automations when tags are assigned to a person.
 * Evaluates the tags, finds any with a `target_workflow_id`, and drops the person
 * into the first step of those workflows (if they aren't already in them).
 */
export async function triggerWorkflowsForTags(
  churchId: string,
  personId: string,
  newTagIds: string[]
): Promise<void> {
  if (!newTagIds || newTagIds.length === 0) return;

  const supabase = createServiceClient();

  // 1. Fetch tags that have a target_workflow_id
  const { data: tags, error: tagsError } = await supabase
    .from('tags')
    .select('id, name, target_workflow_id')
    .eq('church_id', churchId)
    .in('id', newTagIds)
    .not('target_workflow_id', 'is', null);

  if (tagsError) throw tagsError;
  if (!tags || tags.length === 0) return;

  // 2. For each workflow, check if person is already in it, then add them
  for (const tag of tags) {
    if (!tag.target_workflow_id) continue;

    // Already in this workflow (open or finished)? Leave them be.
    const { count: existingCardCount, error: countError } = await supabase
      .from('workflow_cards')
      .select('id', { count: 'exact', head: true })
      .eq('church_id', churchId)
      .eq('workflow_id', tag.target_workflow_id)
      .eq('person_id', personId);
    if (countError) throw countError;
    if (existingCardCount) continue;

    // Fetch first step
    const { data: steps, error: stepsError } = await supabase
      .from('workflow_steps')
      .select('id, default_days_to_complete')
      .eq('church_id', churchId)
      .eq('workflow_id', tag.target_workflow_id)
      .order('position', { ascending: true })
      .limit(1);
    if (stepsError) throw stepsError;
    const firstStep = steps?.[0];
    if (!firstStep) continue;

    // Two requests racing past the check above hit the unique open-card index (23505): fine.
    const { error: insertError } = await supabase.from('workflow_cards').insert({
      church_id: churchId,
      workflow_id: tag.target_workflow_id,
      current_step_id: firstStep.id,
      person_id: personId,
      due_date: firstStep.default_days_to_complete ? churchDatePlusDays(firstStep.default_days_to_complete) : null,
      notes: `Added automatically via tag: ${tag.name}`,
    });
    if (insertError && insertError.code !== '23505') throw insertError;
  }
}
