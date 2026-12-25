create table public.documents (
    id uuid not null default gen_random_uuid(),
    user_id uuid not null default auth.uid(),
    title text not null,
    doc_date date not null,
    tag text not null default ''::text,
    note text not null default ''::text,
    file_name text not null,
    file_type text not null,
    file_size bigint not null default 0,
    storage_path text not null,
    uploaded_at bigint not null default ((extract(epoch from now()) * 1000)::bigint),
    updated_at timestamptz not null default now(),
    constraint documents_pkey primary key (id),
    constraint documents_user_id_fkey
        foreign key (user_id) references auth.users (id) on delete cascade
);

alter table public.documents enable row level security;
grant select, insert, update, delete on public.documents to authenticated;

create index documents_user_doc_date_idx
    on public.documents using btree (user_id, doc_date);

create policy "Users can view their own documents"
    on public.documents
    for select
    to authenticated
    using ((select auth.uid()) = user_id);

create policy "Users can insert their own documents"
    on public.documents
    for insert
    to authenticated
    with check ((select auth.uid()) = user_id);

create policy "Users can update their own documents"
    on public.documents
    for update
    to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

create policy "Users can delete their own documents"
    on public.documents
    for delete
    to authenticated
    using ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'documents',
    'documents',
    false,
    20971520,
    array['image/jpeg', 'image/png', 'image/svg+xml', 'application/pdf']::text[]
);

create policy "Users can read their own document files"
    on storage.objects
    for select
    to authenticated
    using (
        bucket_id = 'documents'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

create policy "Users can upload their own document files"
    on storage.objects
    for insert
    to authenticated
    with check (
        bucket_id = 'documents'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

create policy "Users can update their own document files"
    on storage.objects
    for update
    to authenticated
    using (
        bucket_id = 'documents'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    )
    with check (
        bucket_id = 'documents'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

create policy "Users can delete their own document files"
    on storage.objects
    for delete
    to authenticated
    using (
        bucket_id = 'documents'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );
