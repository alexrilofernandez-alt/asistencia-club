-- =====================================================================
-- 000_esquema_inicial.sql · Asistencia Club
-- Tablas, permisos y funciones de la primera versión.
--   · El técnico crea sus equipos, mete a sus jugadores y pasa lista.
--   · El director deportivo ve todo el club, pero no cambia nada.
--   · Los jugadores no tienen cuenta.
-- =====================================================================

-- ---------- TABLAS ----------
create table public.club (
  id_club   bigint generated always as identity primary key,
  nombre    text not null
);

create table public.usuario (
  id_usuario uuid primary key references auth.users (id) on delete cascade,
  id_club    bigint not null references public.club (id_club),
  nombre     text not null,
  email      text not null,
  rol        text not null default 'tecnico' check (rol in ('director', 'tecnico'))
);

create table public.equipo (
  id_equipo  bigint generated always as identity primary key,
  id_club    bigint not null references public.club (id_club),
  nombre     text not null,
  categoria  text,
  temporada  text not null default '2026/27'
);

create table public.lleva (
  id_usuario uuid   not null references public.usuario (id_usuario) on delete cascade,
  id_equipo  bigint not null references public.equipo (id_equipo) on delete cascade,
  primary key (id_usuario, id_equipo)
);

create table public.jugador (
  id_jugador       bigint generated always as identity primary key,
  id_equipo        bigint not null references public.equipo (id_equipo) on delete cascade,
  nombre_apellidos text not null,
  dorsal           smallint check (dorsal between 0 and 99)
);

create table public.entrenamiento (
  id_entrenamiento bigint generated always as identity primary key,
  id_equipo        bigint not null references public.equipo (id_equipo) on delete cascade,
  fecha            date not null,
  hora             time
);

create table public.asistencia (
  id_entrenamiento bigint not null references public.entrenamiento (id_entrenamiento) on delete cascade,
  id_jugador       bigint not null references public.jugador (id_jugador) on delete cascade,
  asiste           boolean not null,
  motivo           text,           -- opcional: "enfermo", "examen"...
  primary key (id_entrenamiento, id_jugador)
);

create index on public.equipo (id_club);
create index on public.lleva (id_equipo);
create index on public.jugador (id_equipo);
create index on public.entrenamiento (id_equipo, fecha);
create index on public.asistencia (id_jugador);

-- El club de la app (se puede cambiar el nombre en Supabase)
insert into public.club (nombre) values ('Mi club');

-- ---------- FUNCIONES DE AYUDA (esquema privado) ----------
create schema if not exists privado;
grant usage on schema privado to authenticated;

create function privado.mi_club() returns bigint
language sql stable security definer set search_path = '' as $$
  select id_club from public.usuario where id_usuario = auth.uid() $$;

create function privado.es_director() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select rol = 'director' from public.usuario where id_usuario = auth.uid()), false) $$;

create function privado.mis_equipos() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select id_equipo from public.lleva where id_usuario = auth.uid() $$;

-- Puede VER un equipo: si lo lleva, o si es director de su club
create function privado.ve_equipo(p_equipo bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_equipo in (select privado.mis_equipos())
      or (privado.es_director() and exists (
            select 1 from public.equipo e where e.id_equipo = p_equipo and e.id_club = privado.mi_club())) $$;

-- Puede CAMBIAR un equipo: solo si lo lleva
create function privado.lleva_equipo(p_equipo bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_equipo in (select privado.mis_equipos()) $$;

create function privado.equipo_de(p_entrenamiento bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select id_equipo from public.entrenamiento where id_entrenamiento = p_entrenamiento $$;

revoke all on all functions in schema privado from public, anon;
grant execute on all functions in schema privado to authenticated;

-- ---------- FUNCIONES QUE USA LA APP ----------
-- Primera vez que alguien entra: crea su ficha como técnico del club
create function public.crear_perfil(p_nombre text) returns void
language sql security definer set search_path = '' as $$
  insert into public.usuario (id_usuario, id_club, nombre, email)
  select auth.uid(), (select min(id_club) from public.club), trim(p_nombre), auth.jwt() ->> 'email'
  where auth.uid() is not null
  on conflict (id_usuario) do update set nombre = excluded.nombre $$;

-- Un técnico crea un equipo y queda como su responsable
create function public.crear_equipo(p_nombre text, p_categoria text, p_temporada text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not exists (select 1 from public.usuario where id_usuario = auth.uid() and rol = 'tecnico') then
    raise exception 'Solo el cuerpo técnico puede crear equipos';
  end if;
  insert into public.equipo (id_club, nombre, categoria, temporada)
  values (privado.mi_club(), trim(p_nombre), nullif(trim(p_categoria), ''), coalesce(nullif(trim(p_temporada), ''), '2026/27'))
  returning id_equipo into v_id;
  insert into public.lleva (id_usuario, id_equipo) values (auth.uid(), v_id);
  return v_id;
end $$;

revoke all on function public.crear_perfil(text), public.crear_equipo(text, text, text) from public, anon;
grant execute on function public.crear_perfil(text), public.crear_equipo(text, text, text) to authenticated;

-- ---------- QUIÉN VE Y CAMBIA QUÉ (RLS) ----------
alter table public.club          enable row level security;
alter table public.usuario       enable row level security;
alter table public.equipo        enable row level security;
alter table public.lleva         enable row level security;
alter table public.jugador       enable row level security;
alter table public.entrenamiento enable row level security;
alter table public.asistencia    enable row level security;

create policy "ve su club" on public.club for select to authenticated
  using (id_club = privado.mi_club());

create policy "ve su ficha; el director ve las del club" on public.usuario for select to authenticated
  using (id_usuario = auth.uid() or (privado.es_director() and id_club = privado.mi_club()));

create policy "ve equipos" on public.equipo for select to authenticated
  using (privado.ve_equipo(id_equipo));
create policy "cambia sus equipos" on public.equipo for update to authenticated
  using (privado.lleva_equipo(id_equipo)) with check (privado.lleva_equipo(id_equipo) and id_club = privado.mi_club());
create policy "borra sus equipos" on public.equipo for delete to authenticated
  using (privado.lleva_equipo(id_equipo));

create policy "ve quién lleva cada equipo" on public.lleva for select to authenticated
  using (privado.ve_equipo(id_equipo));

create policy "ve jugadores" on public.jugador for select to authenticated
  using (privado.ve_equipo(id_equipo));
create policy "gestiona sus jugadores" on public.jugador for all to authenticated
  using (privado.lleva_equipo(id_equipo)) with check (privado.lleva_equipo(id_equipo));

create policy "ve entrenamientos" on public.entrenamiento for select to authenticated
  using (privado.ve_equipo(id_equipo));
create policy "gestiona sus entrenamientos" on public.entrenamiento for all to authenticated
  using (privado.lleva_equipo(id_equipo)) with check (privado.lleva_equipo(id_equipo));

create policy "ve asistencia" on public.asistencia for select to authenticated
  using (privado.ve_equipo(privado.equipo_de(id_entrenamiento)));
create policy "pasa lista en sus equipos" on public.asistencia for all to authenticated
  using (privado.lleva_equipo(privado.equipo_de(id_entrenamiento)))
  with check (privado.lleva_equipo(privado.equipo_de(id_entrenamiento))
              and exists (select 1 from public.jugador j where j.id_jugador = asistencia.id_jugador
                          and j.id_equipo = privado.equipo_de(asistencia.id_entrenamiento)));

-- Nadie sin cuenta ve nada
revoke all on all tables in schema public from anon;
