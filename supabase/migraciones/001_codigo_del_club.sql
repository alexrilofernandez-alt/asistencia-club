-- =====================================================================
-- 001_codigo_del_club.sql · Asistencia Club
-- Los entrenadores se crean la cuenta solos. Para entrar como entrenador
-- tienen que escribir el CÓDIGO DEL CLUB, que reparte el director.
-- Quien se registra sin el código no ve nada (no tiene ficha en "usuario").
-- =====================================================================

-- 1. Cada club tiene un código (6 letras/números, sin confusiones tipo 0/O)
alter table public.club add column codigo text unique;
update public.club
   set codigo = upper(translate(substr(md5(random()::text), 1, 6), '0o1il', 'XYZKM'))
 where codigo is null;
alter table public.club alter column codigo set not null;

-- 2. Alta de perfil: ahora pide el código del club
drop function if exists public.crear_perfil(text);

create function public.crear_perfil(p_nombre text, p_codigo text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_club bigint;
begin
  if auth.uid() is null then raise exception 'Tienes que entrar con tu cuenta'; end if;

  -- Si ya tiene ficha, solo se actualiza el nombre (el código no hace falta)
  if exists (select 1 from public.usuario where id_usuario = auth.uid()) then
    update public.usuario set nombre = trim(p_nombre) where id_usuario = auth.uid();
    return;
  end if;

  select id_club into v_club from public.club where upper(codigo) = upper(trim(p_codigo));
  if v_club is null then
    raise exception 'Código del club incorrecto' using errcode = 'P0001', hint = 'codigo_incorrecto';
  end if;

  insert into public.usuario (id_usuario, id_club, nombre, email)
  values (auth.uid(), v_club, trim(p_nombre), auth.jwt() ->> 'email');
end $$;

revoke all on function public.crear_perfil(text, text) from public, anon;
grant execute on function public.crear_perfil(text, text) to authenticated;

-- 3. El director deportivo pone (y cambia) el nombre del club
create function public.cambiar_nombre_club(p_nombre text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_director() then
    raise exception 'Solo el director deportivo puede cambiar el nombre del club';
  end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'El nombre no puede estar vacío'; end if;
  update public.club set nombre = trim(p_nombre) where id_club = privado.mi_club();
end $$;

revoke all on function public.cambiar_nombre_club(text) from public, anon;
grant execute on function public.cambiar_nombre_club(text) to authenticated;
