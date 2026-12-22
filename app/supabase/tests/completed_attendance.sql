-- Run after migrations on a disposable test database as service_role.
-- For a legacy restore with a retained FK, start as a fixture role that can
-- insert auth.users(id) and switch to service_role for the application writes.
begin;
do $$
declare
	a uuid := gen_random_uuid();
	b uuid := gen_random_uuid();
	room uuid := gen_random_uuid();
begin
	-- 20260305 normally drops this FK. Check its target, not its name, so
	-- custom-named constraints on older restores are supported too.
	if exists (
		select 1
		from pg_catalog.pg_constraint fk
		join pg_catalog.pg_class target on target.oid = fk.confrelid
		join pg_catalog.pg_namespace ns on ns.oid = target.relnamespace
		where fk.conrelid = 'public.users'::regclass and fk.contype = 'f'
			and ns.nspname = 'auth' and target.relname = 'users'
	) then
		insert into auth.users (id) values (a), (b);
	end if;
	set local role service_role;
	insert into public.users (id, display_name) values (a, 'A'), (b, 'B');
	insert into public.meetings (id, user_id, topic, user_mood, started_at, listening_only)
		values (room, a, 'Test', 'Test', '2026-01-10T09:00:00Z', true);
	if (select meeting_count from public.users where id = a) <> 0 then
		raise exception 'An open meeting counted';
	end if;
	update public.meetings set ended_at = '2026-01-10T10:00:00Z' where id = room;
	update public.meetings set ended_at = '2026-01-10T10:01:00Z' where id = room;
	insert into public.meetings (user_id, topic, user_mood, started_at, ended_at)
		values (a, 'Test', 'Test', '2026-01-03T09:00:00Z', '2026-01-03T10:00:00Z');
	if not exists (
		select 1 from public.users where id = a and meeting_count = 2
			and first_meeting_at = '2026-01-03T09:00:00Z' and last_meeting_at = '2026-01-10T09:00:00Z'
	) or (select meeting_count from public.users where id = b) <> 0 then
		raise exception 'Incorrect attendance after a close retry or an older import';
	end if;
	delete from public.meetings where id = room;
	if not exists (
		select 1 from public.users where id = a and meeting_count = 1 and first_meeting_at = last_meeting_at
	) then
		raise exception 'Incorrect attendance after deletion';
	end if;
end;
$$;
rollback;
