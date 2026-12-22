-- Give each member of the original cast one persistent identity. Never attach
-- a visitor to the cast based on a shared name or rewrite historical references.
alter table public.characters add column if not exists core_slug text;

do $$
declare
	known_slugs constant text[] := array['marcus', 'heather', 'meechie', 'gemini', 'gypsy', 'chrystal'];
	person record;
	candidates text[];
	mapped jsonb := '{}'::jsonb;
begin
	-- Preflight the entire cast before assigning any slug. The legacy adapter
	-- wrote the domain ID into intro_style. Compare both sources when known.
	for person in
		select id, name, intro_style, core_slug
		from public.characters
		where tier = 'core'
		order by id
	loop
		if person.core_slug is not null and not (person.core_slug = any(known_slugs)) then
			raise exception 'Unknown core slug on character %', person.id;
		end if;
		candidates := array(
			select slug from unnest(known_slugs) as cast_member(slug)
			where slug in (person.core_slug, lower(btrim(person.name)), lower(btrim(person.intro_style)))
		);
		if cardinality(candidates) = 0 then
			raise exception 'Unknown core character %. Review legacy identities first.', person.id;
		elsif cardinality(candidates) > 1 then
			raise exception 'Ambiguous core character % matches %', person.id, candidates;
		elsif mapped ? candidates[1] then
			raise exception 'Duplicate core character % on rows % and %',
				candidates[1], mapped ->> candidates[1], person.id
				using hint = 'Inspect participant, speaker, target and callback references before a separate repair.';
		end if;
		mapped := mapped || jsonb_build_object(candidates[1], person.id);
	end loop;

	update public.characters as c
	set core_slug = identity_map.slug
	from jsonb_each_text(mapped) as identity_map(slug, character_id)
	where c.id = identity_map.character_id::uuid and c.core_slug is null;
end;
$$;

-- Snapshot of CORE_CHARACTERS in src/lib/core/characters.ts. Existing rows
-- retain their UUIDs, narrative fields, status and history.
insert into public.characters (
	core_slug, name, tier, archetype, clean_time_start, voice, wound, contradiction, quirk, color, avatar
)
select seed.slug, seed.name, 'core', seed.archetype, seed.clean_time_start, seed.voice,
	seed.wound, seed.contradiction, seed.quirk, seed.color, seed.avatar
from (values
	('marcus', 'Marcus', 'The Chair', date '2014-01-15',
		'Measured, story-driven, starts with Now or See.',
		'Daughter will not speak to him, watched too many people die.',
		'Calm can read as distance.',
		'Always has the chipped coffee cup.', '#D97706', 'M'),
	('heather', 'Heather', 'The Queen Returned', date '2026-02-01',
		'Direct, intense, often starts with Look or Listen.',
		'Prison and trafficking survivor.',
		'Goes so hard she risks burnout.',
		'Leans forward before saying something real.', '#EC4899', 'H'),
	('meechie', 'Meechie', 'The Truth', date '2025-08-20',
		'Deadpan, quotable truth bombs.',
		'Has seen too much and carries it all.',
		'Sees everyone except herself clearly.',
		'Always takes the same seat.', '#8B5CF6', 'Me'),
	('gemini', 'Gemini', 'The War Inside', date '2025-06-10',
		'Contradicts self mid-sentence.',
		'Confused by contradictory selves.',
		'Gets stuck instead of choosing.',
		'Fidgets and restarts thoughts.', '#06B6D4', 'G'),
	('gypsy', 'Gypsy', 'The Runner Who Stopped', date '2024-12-05',
		'Storyteller with city-specific details.',
		'Used in every city before learning to stay.',
		'Romanticizes the road that nearly killed them.',
		'Often references specific cities.', '#F59E0B', 'Gy'),
	('chrystal', 'Chrystal', 'The Proof', date '2023-01-09',
		'Concrete, date-specific, no fluff.',
		'Drug court and couch-surfing history.',
		'Success can make others feel behind.',
		'Checks phone because she coaches others.', '#10B981', 'C')
) as seed(slug, name, archetype, clean_time_start, voice, wound, contradiction, quirk, color, avatar)
where not exists (select from public.characters c where c.core_slug = seed.slug);

do $$
begin
	if not exists (
		select from pg_catalog.pg_constraint
		where conrelid = 'public.characters'::regclass and conname = 'characters_core_slug_check'
	) then
		alter table public.characters add constraint characters_core_slug_check check (
			(tier = 'core' and core_slug is not null and core_slug in (
				'marcus', 'heather', 'meechie', 'gemini', 'gypsy', 'chrystal'
			)) or (tier <> 'core' and core_slug is null)
		);
	end if;
	if not exists (
		select from pg_catalog.pg_constraint
		where conrelid = 'public.characters'::regclass and conname = 'characters_core_slug_key'
	) then
		alter table public.characters add constraint characters_core_slug_key unique (core_slug);
	end if;
end;
$$;

create unique index if not exists characters_core_name_key
	on public.characters (lower(name)) where tier = 'core';

create or replace function public.protect_core_character_identity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
	if old.core_slug is not null and (
		new.core_slug is distinct from old.core_slug or new.id is distinct from old.id
	) then
		raise exception 'Core character slug and UUID are immutable' using errcode = '23514';
	end if;
	return new;
end;
$$;

revoke execute on function public.protect_core_character_identity() from public, anon, authenticated;

create or replace trigger protect_core_character_identity
	before update of core_slug, id on public.characters
	for each row execute function public.protect_core_character_identity();
