alter table public.documents
    alter column file_name drop not null,
    alter column file_type drop not null,
    alter column storage_path drop not null;
