-- <!-- AGENT: DEVOPS -->
-- Update the three Harvest Generation forms while preserving edits to other fields.
-- To revert, restore the prior field settings in the HG Link form builder and publish.
with target_forms as (
  select f.id, f.slug, f.definition, f.draft_definition
  from public.connect_forms f
  join public.churches c on c.id = f.church_id
  where c.slug = 'harvestgen'
    and (f.slug, f.kind) in (('became-a-christian', 'new_christian'), ('water-baptism', 'baptism'), ('serve', 'serve'))
  for update of f
), updated_definitions as (
  select f.id, original.is_draft,
    jsonb_set(original.definition, '{fields}', coalesce((
      select jsonb_agg(
        case
          when (field->>'id', field->>'type') = ('follow_up_consent', 'consent')
            or (f.slug = 'became-a-christian' and field->>'id' = 'contact_method')
            then jsonb_set(field, '{required}', 'false'::jsonb)
          when f.slug = 'water-baptism' and (field->>'id', field->>'type') = ('connect_group', 'dropdown')
            then field || jsonb_build_object(
              'optionsSource', 'inline',
              'options', (
                select jsonb_agg(jsonb_build_object('value', 'hg_' || n, 'label', 'HG ' || n) order by n)
                from generate_series(1, 9) as groups(n)
              ) || jsonb_build_array(jsonb_build_object('value', 'hg_teens', 'label', 'HG Teens'))
            )
          else field
        end order by position
      )
      from jsonb_array_elements(original.definition->'fields') with ordinality as fields(field, position)
      where not (f.slug = 'serve' and field->>'id' = 'availability')
    ), '[]'::jsonb)) as definition
  from target_forms f
  cross join lateral (values (false, f.definition), (true, f.draft_definition)) original(is_draft, definition)
  where jsonb_typeof(original.definition->'fields') = 'array'
)
update public.connect_forms f
set definition = coalesce(live.definition, f.definition),
    draft_definition = coalesce(draft.definition, f.draft_definition),
    definition_version = f.definition_version + case when live.definition is distinct from f.definition then 1 else 0 end,
    updated_at = now()
from target_forms target
left join updated_definitions live on live.id = target.id and not live.is_draft
left join updated_definitions draft on draft.id = target.id and draft.is_draft
where f.id = target.id
  and (coalesce(live.definition, f.definition) is distinct from f.definition
    or coalesce(draft.definition, f.draft_definition) is distinct from f.draft_definition);
