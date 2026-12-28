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
