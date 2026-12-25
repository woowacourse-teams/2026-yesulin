alter table event_registration_photo_uploads
    add column cleanup_started boolean not null default false;
