import { createServiceClient } from '@/lib/supabase/server';
import {
  PersonSummary,
  SmartListFilters,
  SmartListRule,
} from '@/lib/types';
import { addSignedPhotoUrls } from '@/lib/people/photos';
import { fetchAllRows } from '@/lib/supabase/fetch-all';

export async function evaluateSmartList(
  filters: SmartListFilters,
  churchId: string,
  options: { limit?: number; offset?: number; withPhotos?: boolean } = {}
): Promise<{ people: PersonSummary[]; total: number }> {
  const supabase = createServiceClient();

  // Basic validation
  if (!filters || !filters.rules || filters.rules.length === 0) {
    return { people: [], total: 0 };
  }

  // shortcut: rules are evaluated in memory over every person (paged reads). Fine for a few
  // tens of thousands of people; move to a SQL function if a church grows far past that.
  // Fetch all people with tags for this church
  const allPeople = await fetchAllRows((from, to) => supabase
    .from('people')
    .select(`
      id, display_id, first_name, last_name, email, phone, status, campus, gender, created_at, updated_at, photo_url, photo_path,
      person_tags!person_tags_church_person_fk(tag_id)
    `)
    .eq('church_id', churchId)
    .order('last_name')
    .order('first_name')
    .order('id')
    .range(from, to));

  const matched = allPeople.filter(person => {
    const personTags = person.person_tags?.map(
      (personTag: { tag_id: string }) => personTag.tag_id
    ) || [];

    const evaluateRule = (rule: SmartListRule) => {
      if (rule.field === 'status') {
        if (rule.op === 'is') return person.status === rule.value;
        if (rule.op === 'is_not') return person.status !== rule.value;
      }
      if (rule.field === 'campus') {
        const c = (person.campus || '').toLowerCase();
        const v = (rule.value || '').toLowerCase();
        if (rule.op === 'is') return c === v;
        if (rule.op === 'is_not') return c !== v;
        if (rule.op === 'contains') return c.includes(v);
      }
      if (rule.field === 'gender') {
        if (rule.op === 'is') return person.gender === rule.value;
      }
      if (rule.field === 'created_at') {
        const pDate = new Date(person.created_at).getTime();
        if (rule.op === 'within_last_days') {
          const cutoff = Date.now() - parseInt(rule.value ?? '0') * 86400000;
          return pDate >= cutoff;
        }
        if (rule.op === 'is_before') return pDate < new Date(rule.value ?? '').getTime();
        if (rule.op === 'is_after') return pDate > new Date(rule.value ?? '').getTime();
      }
      if (rule.field === 'has_no_email') {
        return !person.email;
      }
      if (rule.field === 'tag') {
        if (rule.op === 'includes') return personTags.includes(rule.value ?? '');
        if (rule.op === 'excludes') return !personTags.includes(rule.value ?? '');
      }
      return false;
    };

    if (filters.operator === 'AND') {
      return filters.rules.every(evaluateRule);
    } else {
      return filters.rules.some(evaluateRule);
    }
  });

  const total = matched.length;
  
  // Apply limit/offset
  let paginated = matched;
  if (options.offset !== undefined) {
    paginated = paginated.slice(options.offset);
  }
  if (options.limit !== undefined) {
    paginated = paginated.slice(0, options.limit);
  }

  // Format to PersonSummary
  const resultPeople = paginated.map(p => ({
    id: p.id,
    display_id: p.display_id,
    first_name: p.first_name,
    last_name: p.last_name,
    email: p.email,
    phone: p.phone,
    status: p.status,
    campus: p.campus,
    photo_url: p.photo_url,
    photo_path: p.photo_path,
    tags: [], // Could join full tags if needed, but summary is usually enough
    created_at: p.created_at,
    updated_at: p.updated_at,
  })) as PersonSummary[];

  const signedPeople = options.withPhotos === false ? resultPeople : await addSignedPhotoUrls(resultPeople, churchId);

  return {
    people: signedPeople,
    total
  };
}
