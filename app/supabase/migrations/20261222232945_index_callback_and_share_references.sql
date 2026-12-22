-- Cover the remaining inbound references used when resolving or removing history.
create index if not exists callbacks_origin_share_idx on public.callbacks (origin_share_id);
create index if not exists callbacks_parent_idx on public.callbacks (parent_callback_id);
create index if not exists shares_target_character_idx on public.shares (target_character_id);
