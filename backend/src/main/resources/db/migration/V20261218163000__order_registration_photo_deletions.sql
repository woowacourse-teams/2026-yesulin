alter table event_registration_photo_deletions
    add column queued_at datetime(6) not null default current_timestamp(6);

create index idx_event_registration_photo_deletions_queue on event_registration_photo_deletions (queued_at, id);
