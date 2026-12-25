alter table public.documents
    add column completed_at timestamptz;

create index documents_user_completed_at_idx
    on public.documents using btree (user_id, completed_at);

create index documents_expired_archive_idx
    on public.documents using btree (completed_at)
    where completed_at is not null;
