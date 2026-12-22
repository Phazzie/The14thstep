-- Run on disposable PostgreSQL after the migrations. The identity probe's
-- --local-sql output inserts the migration again at the marker below.
begin;
create temporary table identity_snapshot on commit drop as
	select id, core_slug from public.characters where tier = 'core';

-- REAPPLY_IDENTITY_MIGRATION

do $$
begin
	if exists (
		select id, core_slug from identity_snapshot
		except select id, core_slug from public.characters where tier = 'core'
	) or (select count(*) from identity_snapshot) <> 6 then
		raise exception 'Core identity changed on migration replay or a prior seed was missing';
	end if;
end;
$$;

set local role service_role;
do $$
declare
	chair_slug constant text := 'marcus';
	unknown_slug constant text := 'outsider';
	expected constant text[] := array['chrystal', 'gemini', 'gypsy', 'heather', chair_slug, 'meechie'];
	visitor uuid;
begin
	if (select array_agg(core_slug order by core_slug) from public.characters where tier = 'core')
		is distinct from expected then
		raise exception 'Expected exactly six canonical core slugs';
	end if;
	begin
		update public.characters set core_slug = null where core_slug = chair_slug;
		raise exception 'Core slug was mutable';
	exception when check_violation then
		if sqlerrm <> 'Core character slug and UUID are immutable' then raise; end if;
	end;
	begin
		update public.characters set id = gen_random_uuid() where core_slug = chair_slug;
		raise exception 'Core UUID was mutable';
	exception when check_violation then
		if sqlerrm <> 'Core character slug and UUID are immutable' then raise; end if;
	end;
	begin
		update public.characters set name = (select upper(name) from public.characters where core_slug = chair_slug)
		where core_slug = 'gypsy';
		raise exception 'Case-insensitive duplicate name accepted';
	exception when unique_violation then null;
	end;

	-- A visitor may share a name, but cannot acquire a core slug. The same
	-- test row lets us isolate the slug check from the core-name index.
	insert into public.characters (
		name, tier, archetype, clean_time_start, voice, wound, contradiction, quirk, color, avatar
	)
	select name, 'visitor', archetype, clean_time_start, voice, wound, contradiction, quirk, color, avatar
	from public.characters where core_slug = chair_slug
	returning id into strict visitor;
	-- Give this visitor a distinct name before testing the slug constraint.
	-- A name collision could otherwise make the duplicate-slug case pass.
	update public.characters set name = 'Other' where id = visitor;
	begin
		update public.characters set core_slug = unknown_slug where id = visitor;
		raise exception 'Non-core character accepted a slug';
	exception when check_violation then null;
	end;
	begin
		update public.characters set tier = 'core' where id = visitor;
		raise exception 'Core character accepted a null slug';
	exception when check_violation then null;
	end;
	begin
		update public.characters set tier = 'core', core_slug = unknown_slug where id = visitor;
		raise exception 'Unknown core slug accepted';
	exception when check_violation then null;
	end;
	begin
		update public.characters set tier = 'core', core_slug = chair_slug where id = visitor;
		raise exception 'Duplicate core slug accepted';
	exception when unique_violation then null;
	end;
end;
$$;
rollback;
