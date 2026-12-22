create table event_registration_photo_deletions
(
    id         bigint       not null auto_increment,
    object_key varchar(500) not null,
    constraint pk_event_registration_photo_deletions primary key (id),
    constraint uk_event_registration_photo_deletions_key unique (object_key)
);

insert into event_registration_photo_deletions (object_key)
select object_key from event_registration_photo_uploads where cleanup_started = true;

delete from event_registration_photo_uploads
where cleanup_started = true and object_key in (select object_key from event_registration_photo_deletions);
