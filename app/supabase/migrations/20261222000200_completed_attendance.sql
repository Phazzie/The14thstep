-- Profile memory is per owner. Count completed rooms once, including listening
-- meetings. Retrying a close, correcting a date or removing a room must be safe.
create index if not exists meetings_completed_by_owner
	on public.meetings (user_id, started_at) where ended_at is not null;

create or replace function public.refresh_completed_attendance()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
	owner_id uuid;
begin
	-- Serialize refreshes in stable order while remaining compatible with
	-- the KEY SHARE locks taken by concurrent meetings.user_id FK checks.
	for owner_id in
		select id from public.users
		where id in (
			case when tg_op <> 'INSERT' then old.user_id end,
			case when tg_op <> 'DELETE' then new.user_id end
		)
		order by id for no key update
	loop
		update public.users as profile
		set (meeting_count, first_meeting_at, last_meeting_at) = (
			select count(*)::integer, min(started_at), max(started_at)
			from public.meetings
			where user_id = owner_id and ended_at is not null
		)
		where profile.id = owner_id;
	end loop;
	return null;
end;
$$;

revoke execute on function public.refresh_completed_attendance() from public, anon, authenticated;
drop trigger if exists completed_attendance on public.meetings;
create trigger completed_attendance
	after insert or delete or update of ended_at, started_at, user_id on public.meetings
	for each row execute function public.refresh_completed_attendance();

-- Keep legacy profiles without a meeting record untouched.
update public.users as profile
set meeting_count = totals.n, first_meeting_at = totals.first_at, last_meeting_at = totals.last_at
from (
	select user_id, count(ended_at)::integer as n,
		min(started_at) filter (where ended_at is not null) as first_at,
		max(started_at) filter (where ended_at is not null) as last_at
	from public.meetings group by user_id
) as totals
where profile.id = totals.user_id;
