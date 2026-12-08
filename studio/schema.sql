create table if not exists public.projects (
 id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,
 title text not null, prompt text not null, kind text not null check (kind in ('image','cartoon','video')),
 path text not null, mime text not null, bytes bigint not null, created_at timestamptz default now()
);
alter table public.projects enable row level security;
create policy "own projects" on public.projects for all to authenticated
 using (auth.uid()=user_id) with check (auth.uid()=user_id);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values ('studio','studio',false,25000000,array['image/jpeg','image/png','video/mp4','video/webm'])
 on conflict (id) do nothing;
create policy "own studio files" on storage.objects for all to authenticated
 using(bucket_id='studio' and (storage.foldername(name))[1]=auth.uid()::text)
 with check(bucket_id='studio' and (storage.foldername(name))[1]=auth.uid()::text);
