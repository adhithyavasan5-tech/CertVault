create table if not exists public.profiles(
 id uuid primary key references auth.users on delete cascade,
 full_name text not null default '' check(char_length(trim(full_name)) between 1 and 150),
 age smallint check(age between 1 and 120),
 phone_number text check(char_length(phone_number) <= 32),
 avatar_url text check(avatar_url like id::text||'/%'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());

do $$
begin
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='user_id')
 and not exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='id') then
  alter table public.profiles rename column user_id to id;
 end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='phone')
 and not exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='phone_number') then
  alter table public.profiles rename column phone to phone_number;
 end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='avatar_path')
 and not exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='avatar_url') then
  alter table public.profiles rename column avatar_path to avatar_url;
 end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='created_at') then
  alter table public.profiles add column created_at timestamptz not null default now();
 end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='updated_at') then
  alter table public.profiles add column updated_at timestamptz not null default now();
 end if;
end $$;

alter table public.profiles enable row level security;
do $$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='profiles' and policyname='profiles_own') then
  create policy profiles_own on public.profiles for all to authenticated
   using(id=auth.uid()) with check(id=auth.uid());
 end if;
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('profile-images','profile-images',false,5242880,array['image/jpeg','image/png','image/webp'])
 on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
do $$
begin
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='profile_images_own') then
  create policy profile_images_own on storage.objects for all to authenticated
   using(bucket_id='profile-images' and (storage.foldername(name))[1]=auth.uid()::text)
   with check(bucket_id='profile-images' and (storage.foldername(name))[1]=auth.uid()::text);
 end if;
end $$;
