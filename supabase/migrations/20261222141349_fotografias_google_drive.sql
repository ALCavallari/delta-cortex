-- Somente estruturas incrementais. Não copia, exclui nem modifica arquivos existentes.
begin;

create table public.fotografias_drive_arquivos (
  storage_path text primary key,
  upload_id uuid not null unique default gen_random_uuid(),
  fotografia_id text not null,
  registro_id text not null,
  visita_id text not null references public.visitas_sistematicas(id) on delete restrict,
  visita_operacional_id text not null references public.visitas_sistematicas(id) on delete restrict,
  projeto_id text not null references public.projetos(id) on delete restrict,
  autor_id uuid references auth.users(id) on delete set null,
  pasta_raiz text not null,
  drive_file_id text not null unique,
  sessao_url text,
  tamanho_bytes bigint not null check (tamanho_bytes between 1 and 52428800),
  tipo_mime text not null check (tipo_mime in ('image/jpeg','image/png','image/webp')),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  confirmado_em timestamptz,
  origem_supabase boolean not null default false,
  original_removido_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (autor_id, fotografia_id, sha256),
  check (split_part(storage_path, '/', 1) = visita_id and
    split_part(storage_path, '/', 2) = 'fotografias' and split_part(storage_path, '/', 3) = fotografia_id)
);
create index fotografias_drive_fotografia_idx on public.fotografias_drive_arquivos(fotografia_id);
create table public.fotografias_drive_pastas (
  chave text primary key,
  drive_folder_id text not null unique
);

-- Credenciais de retomada e IDs externos não são expostos à aplicação cliente.
alter table public.fotografias_drive_arquivos enable row level security;
alter table public.fotografias_drive_pastas enable row level security;
revoke all on public.fotografias_drive_arquivos, public.fotografias_drive_pastas from public, anon, authenticated;
grant select, insert, update on public.fotografias_drive_arquivos, public.fotografias_drive_pastas to service_role;

-- Preserva os RPCs e caminhos atuais. Somente uma cópia confirmada pelo servidor
-- pode substituir a existência do objeto físico no Storage para uma nova fotografia.
create function delta_cortex_private.conferir_fotografia_drive()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'visitas_sistematicas_fotografias' then
    if exists (
      select 1 from public.fotografias_drive_arquivos d
      where d.storage_path = new.storage_path and d.fotografia_id = new.id
        and d.registro_id = new.registro_id and d.visita_id = new.visita_id
        and d.autor_id = (select auth.uid()) and d.confirmado_em is not null
        and d.tamanho_bytes = new.tamanho_bytes and d.tipo_mime = new.tipo_mime
        and not d.origem_supabase
    ) then return new; end if;
  end if;
  if not exists (
    select 1 from storage.objects o where o.bucket_id = new.storage_bucket
      and o.name = new.storage_path and o.owner_id = (select auth.uid())::text
  ) then
    raise exception 'O arquivo privado precisa existir e pertencer ao autor do envio' using errcode = '23503';
  end if;
  return new;
end $$;
revoke all on function delta_cortex_private.conferir_fotografia_drive() from public, anon, authenticated;

-- Não substitui a validação usada por relatórios, KMZ e demais documentos.
-- Se o trigger já foi reorganizado no banco real, aborta para revisão manual.
do $$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.visitas_sistematicas_fotografias'::regclass
      and tgname = 'conferir_fotografia' and tgfoid = 'delta_cortex_private.conferir_objeto()'::regprocedure) then
    raise exception 'O trigger de fotografias difere da estrutura inicial. Revise antes de aplicar a migration.';
  end if;
end $$;
drop trigger conferir_fotografia on public.visitas_sistematicas_fotografias;
create trigger conferir_fotografia before insert on public.visitas_sistematicas_fotografias
  for each row execute function delta_cortex_private.conferir_fotografia_drive();

commit;
