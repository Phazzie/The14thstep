-- For upgrades stopped BEFORE 20260319_000003 only. Run on a restored copy first.
-- Old versions did not record seat order. Preserve any known seats and put the
-- remaining seats after them in a stable order, with the chair first among ties.
begin;
alter table public.meeting_participants add column if not exists seat_order integer;

with numbered as (
	select meeting_id, character_id,
		coalesce(max(seat_order) over (partition by meeting_id), -1)
		+ row_number() over (
			partition by meeting_id, (seat_order is null)
			order by (role = 'chair') desc, character_id
		) as seat
	from public.meeting_participants
)
update public.meeting_participants as seat
set seat_order = numbered.seat
from numbered
where seat.meeting_id = numbered.meeting_id
	and seat.character_id = numbered.character_id
	and seat.seat_order is null;

do $$
begin
	if exists (
		select 1 from public.meeting_participants
		group by meeting_id, seat_order having count(*) > 1
	) then
		raise exception 'Existing seats conflict. Review before upgrading.';
	end if;
end $$;
commit;
