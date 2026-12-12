-- One private profile photo per user. Explicit opt-in to matched users only.
begin;
alter table public.profiles add column photo_visibility text not null default 'private'
check(photo_visibility in ('private','matches'));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('profile-photos','profile-photos',false,5242880,array['image/jpeg'])
on conflict(id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['image/jpeg'];
create function public.can_read_profile_photo(path text)
returns boolean language sql stable security definer set search_path=''
as $$
 select exists(
   select 1 from public.profiles p
   where path=p.id::text||'/avatar.jpg'
   and (p.id=auth.uid() or (
     p.photo_visibility='matches' and p.visible and p.suspended_at is null
     and exists(select 1 from public.conversations c
       where p.id in (c.member_a,c.member_b) and public.can_read_conversation(c.id))
   ))
 )
$$;
revoke all on function public.can_read_profile_photo(text) from public;
grant execute on function public.can_read_profile_photo(text) to authenticated;
create function public.can_write_profile_photo(path text)
returns boolean language sql stable security definer set search_path=''
as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.suspended_at is null and path=p.id::text||'/avatar.jpg')
$$;
revoke all on function public.can_write_profile_photo(text) from public;
grant execute on function public.can_write_profile_photo(text) to authenticated;
create policy zwaj_photo_select on storage.objects for select to authenticated
using(bucket_id='profile-photos' and public.can_read_profile_photo(name));
create policy zwaj_photo_insert on storage.objects for insert to authenticated
with check(bucket_id='profile-photos' and public.can_write_profile_photo(name));
create policy zwaj_photo_update on storage.objects for update to authenticated
using(bucket_id='profile-photos' and public.can_write_profile_photo(name))
with check(bucket_id='profile-photos' and public.can_write_profile_photo(name));
create policy zwaj_photo_delete on storage.objects for delete to authenticated
using(bucket_id='profile-photos' and name=auth.uid()::text||'/avatar.jpg');
commit;
