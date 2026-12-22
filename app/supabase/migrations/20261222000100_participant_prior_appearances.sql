-- Keep return evidence on this seat. Updating characters.meeting_count would
-- retroactively change prior rooms and mix histories for shared characters.
alter table public.meeting_participants
	add column if not exists prior_appearances integer not null default 0
	check (prior_appearances >= 0),
	add column if not exists prior_regular boolean not null default false
	check (not prior_regular or prior_appearances > 0);
