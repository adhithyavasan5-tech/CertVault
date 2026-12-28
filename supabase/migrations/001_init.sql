create table public.certificates(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users on delete cascade,
 title text not null check(char_length(trim(title)) between 1 and 150),
 category text not null default 'Other',
 created_at timestamptz not null default now(),
 deleted_at timestamptz,
 unique(id,user_id));
create table public.pages(
 id uuid primary key default gen_random_uuid(),
 certificate_id uuid not null,
 user_id uuid not null default auth.uid(),
 path text not null unique check(path like user_id::text||'/%'),
 position int not null,
 rotation int not null default 0 check(rotation in(0,90,180,270)),
 foreign key(certificate_id,user_id) references public.certificates(id,user_id) on delete cascade);
create index on public.certificates(user_id,created_at desc);
create index on public.pages(certificate_id,position);
alter table public.certificates enable row level security;
alter table public.pages enable row level security;
create policy own on public.certificates for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own on public.pages for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('certificates','certificates',false,10485760,array['image/jpeg','image/png']);
create policy certvault_own on storage.objects for all to authenticated
 using(bucket_id='certificates' and (storage.foldername(name))[1]=auth.uid()::text)
 with check(bucket_id='certificates' and (storage.foldername(name))[1]=auth.uid()::text);
