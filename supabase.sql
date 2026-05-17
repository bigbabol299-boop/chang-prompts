create table if not exists public.prompt_libraries (
  library_id text primary key,
  encrypted_payload text not null,
  updated_at timestamptz not null default now()
);

alter table public.prompt_libraries enable row level security;

drop policy if exists "prompt libraries anon read" on public.prompt_libraries;
create policy "prompt libraries anon read"
on public.prompt_libraries
for select
to anon
using (true);

drop policy if exists "prompt libraries anon insert" on public.prompt_libraries;
create policy "prompt libraries anon insert"
on public.prompt_libraries
for insert
to anon
with check (true);

drop policy if exists "prompt libraries anon update" on public.prompt_libraries;
create policy "prompt libraries anon update"
on public.prompt_libraries
for update
to anon
using (true)
with check (true);
