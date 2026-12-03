// =====================================================================
// app.js · Asistencia Club
// Técnico: crea sus equipos, mete a sus jugadores y pasa lista.
// Director deportivo: ve todo el club, sin cambiar nada.
// =====================================================================

// Conexión a Supabase (la "publishable key" es pública por diseño:
// lo que protege los datos son las reglas de seguridad de la base de datos)
const db = window.supabase.createClient(
  'https://sxylkvxjaqmbkqnuvjfp.supabase.co',
  'sb_publishable_m4p-cIO1xNRFnFGK6nlg3Q_QK0PxeRa'
);

const estado = {
  usuario: null,       // fila de "usuario" (nombre, rol, club)
  club: null,
  equipos: [],
  equipo: null,        // equipo elegido (técnico)
  jugadores: [],
  dia: hoyISO(),       // día de "Pasar lista"
  marcas: new Map(),   // id_jugador → { asiste, motivo }
  guardadas: false,
  pestana: 'lista',
};

// ---------------------------------------------------------------------
// AYUDAS
// ---------------------------------------------------------------------
const $ = (id) => document.getElementById(id);

function crear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto != null) el.textContent = texto;
  return el;
}

function hoyISO() { return aISO(new Date()); }
function aISO(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function aFecha(iso) { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d); }
function sumarDias(iso, n) { const d = aFecha(iso); d.setDate(d.getDate() + n); return aISO(d); }
const fechaCorta = (iso) => aFecha(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

function mensaje(id, texto, tipo = 'error') {
  const el = $(id);
  el.textContent = texto;
  el.className = 'mensaje' + (tipo === 'ok' ? ' ok' : '');
}

let temporizadorAviso;
function aviso(texto, tipo = 'ok') {
  const el = $('aviso');
  el.textContent = texto;
  el.className = 'aviso visible' + (tipo === 'error' ? ' error' : '');
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => (el.className = 'aviso'), 2600);
}

// Traduce los errores de Supabase a algo entendible
function explicarError(error) {
  const t = `${error?.code ?? ''} ${error?.message ?? ''}`;
  if (/Invalid login/i.test(t)) return 'Email o contraseña incorrectos.';
  if (/Email not confirmed/i.test(t)) return 'Esta cuenta aún no está confirmada.';
  if (/42501|row-level security|permission/i.test(t)) return 'No tienes permiso para hacer esto.';
  if (/Failed to fetch|NetworkError/i.test(t)) return 'Sin conexión. Revisa internet y vuelve a intentarlo.';
  return 'Algo ha fallado: ' + (error?.message ?? 'error desconocido');
}

function datos(form) {
  const d = {};
  for (const [k, v] of new FormData(form)) { const s = String(v).trim(); d[k] = s === '' ? null : s; }
  return d;
}

function mostrar(vista) {
  for (const v of ['login', 'perfil', 'app']) $('vista-' + v).hidden = v !== vista;
}

// Porcentaje de asistencia de un grupo de marcas
function porcentaje(marcas) {
  if (!marcas.length) return null;
  return Math.round((marcas.filter((m) => m.asiste).length / marcas.length) * 100);
}

function barraPct(pct) {
  const caja = crear('div', 'barra');
  const fondo = crear('span', 'barra-fondo');
  const relleno = crear('span', 'barra-relleno' + (pct == null ? '' : pct < 70 ? ' bajo' : pct < 85 ? ' medio' : ''));
  relleno.style.width = (pct ?? 0) + '%';
  fondo.appendChild(relleno);
  caja.append(fondo, crear('span', 'pct', pct == null ? '–' : pct + ' %'));
  return caja;
}

// ---------------------------------------------------------------------
// ENTRAR Y SALIR
// ---------------------------------------------------------------------
$('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = e.target.querySelector('button');
  boton.disabled = true;
  const { email, password } = datos(e.target);
  const { error } = await db.auth.signInWithPassword({ email, password });
  boton.disabled = false;
  if (error) mensaje('mensaje-login', explicarError(error));
});

$('boton-salir').addEventListener('click', () => db.auth.signOut());

$('form-perfil').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { nombre } = datos(e.target);
  const { error } = await db.rpc('crear_perfil', { p_nombre: nombre });
  if (error) return mensaje('mensaje-perfil', explicarError(error));
  await alEntrar();
});

let ultimoUsuario;   // undefined hasta la primera comprobación
db.auth.onAuthStateChange((_evento, sesion) => {
  const id = sesion?.user?.id ?? null;
  if (id === ultimoUsuario) return;     // evita recargar al refrescar el token
  ultimoUsuario = id;
  if (!id) { estado.usuario = null; mostrar('login'); return; }
  setTimeout(alEntrar, 0);
});

async function alEntrar() {
  const { data: { user } } = await db.auth.getUser();
  if (!user) return mostrar('login');
  const { data: u, error } = await db.from('usuario').select('id_usuario, nombre, rol, id_club, club(nombre)').eq('id_usuario', user.id).maybeSingle();
  if (error) { mostrar('login'); return mensaje('mensaje-login', explicarError(error)); }
  if (!u) return mostrar('perfil');

  estado.usuario = u;
  $('nombre-club').textContent = u.club?.nombre ?? '';
  $('rol').textContent = u.rol === 'director' ? 'Director deportivo' : 'Cuerpo técnico';
  mostrar('app');
  $('zona-tecnico').hidden = u.rol === 'director';
  $('zona-director').hidden = u.rol !== 'director';
  if (u.rol === 'director') await cargarDirector();
  else await cargarEquiposTecnico();
}

// ---------------------------------------------------------------------
// TÉCNICO · EQUIPOS
// ---------------------------------------------------------------------
async function cargarEquiposTecnico(elegir = null) {
  // Las reglas de seguridad solo devuelven los equipos que lleva
  const { data, error } = await db.from('equipo').select('id_equipo, nombre, categoria, temporada').order('nombre');
  if (error) return aviso(explicarError(error), 'error');
  estado.equipos = data;

  const guardado = Number(localStorageSeguro('equipo'));
  const id = elegir ?? (data.some((e) => e.id_equipo === guardado) ? guardado : data[0]?.id_equipo);
  pintarListaEquipos();
  $('sin-equipos').hidden = data.length > 0;
  $('con-equipo').hidden = data.length === 0;
  $('titulo').textContent = data.length ? '' : 'Hola, ' + estado.usuario.nombre.split(' ')[0];
  if (id) await elegirEquipo(id);
}

function pintarListaEquipos() {
  const nav = $('lista-equipos');
  nav.innerHTML = '';
  if (estado.usuario.rol === 'director') return;
  for (const e of estado.equipos) {
    const b = crear('button', e.id_equipo === estado.equipo?.id_equipo ? 'activo' : '', e.nombre);
    b.type = 'button';
    b.addEventListener('click', () => elegirEquipo(e.id_equipo));
    nav.appendChild(b);
  }
  if (estado.equipos.length) {
    const nuevo = crear('button', 'nuevo', '+ Equipo');
    nuevo.type = 'button';
    nuevo.addEventListener('click', abrirNuevoEquipo);
    nav.appendChild(nuevo);
  }
}

async function elegirEquipo(id) {
  estado.equipo = estado.equipos.find((e) => e.id_equipo === id);
  localStorageSeguro('equipo', id);
  $('titulo').textContent = estado.equipo.nombre;
  pintarListaEquipos();
  await cargarJugadores();
  await mostrarPestana(estado.pestana);
}

function localStorageSeguro(clave, valor) {
  try {
    if (valor === undefined) return localStorage.getItem('asistencia-' + clave);
    localStorage.setItem('asistencia-' + clave, valor);
  } catch { return null; }
}

function abrirNuevoEquipo() {
  $('form-equipo').reset();
  mensaje('mensaje-equipo', '');
  $('dialogo-equipo').showModal();
}
document.querySelectorAll('[data-nuevo-equipo]').forEach((b) => b.addEventListener('click', abrirNuevoEquipo));
document.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

$('form-equipo').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = datos(e.target);
  const { data: id, error } = await db.rpc('crear_equipo', { p_nombre: d.nombre, p_categoria: d.categoria ?? '', p_temporada: d.temporada ?? '' });
  if (error) return mensaje('mensaje-equipo', explicarError(error));
  $('dialogo-equipo').close();
  estado.pestana = 'jugadores';
  await cargarEquiposTecnico(id);
  aviso('Equipo creado. Ahora añade a tus jugadores.');
});

$('borrar-equipo').addEventListener('click', async () => {
  const e = estado.equipo;
  if (!confirm(`¿Borrar ${e.nombre}? Se borrarán sus jugadores y toda su asistencia. No se puede deshacer.`)) return;
  const { error } = await db.from('equipo').delete().eq('id_equipo', e.id_equipo);
  if (error) return aviso(explicarError(error), 'error');
  estado.equipo = null;
  estado.pestana = 'lista';
  await cargarEquiposTecnico();
  aviso('Equipo borrado');
});

// Pestañas
document.querySelectorAll('[data-pestana]').forEach((b) => b.addEventListener('click', () => mostrarPestana(b.dataset.pestana)));
async function mostrarPestana(nombre) {
  estado.pestana = nombre;
  document.querySelectorAll('[data-pestana]').forEach((b) => b.classList.toggle('activa', b.dataset.pestana === nombre));
  for (const p of ['lista', 'jugadores', 'resumen']) $('panel-' + p).hidden = p !== nombre;
  if (nombre === 'lista') await cargarDia();
  if (nombre === 'jugadores') pintarPlantilla();
  if (nombre === 'resumen') await pintarResumen($('panel-resumen'), estado.equipo, estado.jugadores);
}

// ---------------------------------------------------------------------
// TÉCNICO · JUGADORES
// ---------------------------------------------------------------------
async function cargarJugadores() {
  const { data, error } = await db.from('jugador').select('id_jugador, nombre_apellidos, dorsal')
    .eq('id_equipo', estado.equipo.id_equipo).order('dorsal', { nullsFirst: false }).order('nombre_apellidos');
  if (error) return aviso(explicarError(error), 'error');
  estado.jugadores = data;
}

function pintarPlantilla() {
  const ul = $('plantilla');
  ul.innerHTML = '';
  for (const j of estado.jugadores) {
    const li = crear('li');
    const quitar = crear('button', 'quitar', 'Quitar');
    quitar.type = 'button';
    quitar.addEventListener('click', () => quitarJugador(j));
    li.append(crear('span', 'dorsal', j.dorsal ?? '–'), crear('span', 'nombre', j.nombre_apellidos), quitar);
    ul.appendChild(li);
  }
  if (!estado.jugadores.length) ul.appendChild(crear('li', 'vacio-texto', 'Todavía no hay jugadores.'));
}

$('form-jugador').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = datos(e.target);
  const { error } = await db.from('jugador').insert({
    id_equipo: estado.equipo.id_equipo, nombre_apellidos: d.nombre_apellidos, dorsal: d.dorsal == null ? null : Number(d.dorsal),
  });
  if (error) return mensaje('mensaje-jugador', explicarError(error));
  mensaje('mensaje-jugador', '');
  e.target.reset();
  e.target.elements.nombre_apellidos.focus();
  await cargarJugadores();
  pintarPlantilla();
});

async function quitarJugador(j) {
  if (!confirm(`¿Quitar a ${j.nombre_apellidos}? Se borrará también su asistencia.`)) return;
  const { error } = await db.from('jugador').delete().eq('id_jugador', j.id_jugador);
  if (error) return aviso(explicarError(error), 'error');
  await cargarJugadores();
  pintarPlantilla();
}

// ---------------------------------------------------------------------
// TÉCNICO · PASAR LISTA
// ---------------------------------------------------------------------
$('dia-anterior').addEventListener('click', () => { estado.dia = sumarDias(estado.dia, -1); cargarDia(); });
$('dia-siguiente').addEventListener('click', () => { estado.dia = sumarDias(estado.dia, 1); cargarDia(); });

async function cargarDia() {
  const f = aFecha(estado.dia);
  $('dia-semana').textContent = estado.dia === hoyISO() ? 'Hoy, ' + f.toLocaleDateString('es-ES', { weekday: 'long' }) : f.toLocaleDateString('es-ES', { weekday: 'long' });
  $('dia-fecha').textContent = f.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
  $('dia-siguiente').disabled = estado.dia >= hoyISO();

  estado.marcas = new Map();
  estado.guardadas = false;
  const { data: ent } = await db.from('entrenamiento').select('id_entrenamiento')
    .eq('id_equipo', estado.equipo.id_equipo).eq('fecha', estado.dia).order('id_entrenamiento').limit(1);
  estado.entrenamiento = ent?.[0]?.id_entrenamiento ?? null;
  if (estado.entrenamiento) {
    const { data } = await db.from('asistencia').select('id_jugador, asiste, motivo').eq('id_entrenamiento', estado.entrenamiento);
    for (const a of data ?? []) estado.marcas.set(a.id_jugador, { asiste: a.asiste, motivo: a.motivo ?? '' });
    estado.guardadas = (data ?? []).length > 0;
  }
  pintarLista();
}

function pintarLista() {
  const ol = $('lista-jugadores');
  ol.innerHTML = '';
  $('lista-vacia').hidden = estado.jugadores.length > 0;
  for (const j of estado.jugadores) {
    const m = estado.marcas.get(j.id_jugador);
    const li = crear('li', 'fila');
    const marcas = crear('div', 'marcas');
    const si = crear('button', 'marca si', '✓');
    const no = crear('button', 'marca no', '✗');
    si.type = no.type = 'button';
    si.setAttribute('aria-label', 'Asiste');
    no.setAttribute('aria-label', 'No asiste');
    si.setAttribute('aria-pressed', m?.asiste === true);
    no.setAttribute('aria-pressed', m?.asiste === false);
    si.addEventListener('click', () => marcar(j.id_jugador, true));
    no.addEventListener('click', () => marcar(j.id_jugador, false));
    marcas.append(si, no);
    li.append(crear('span', 'dorsal', j.dorsal ?? '–'), crear('span', 'nombre', j.nombre_apellidos), marcas);

    if (m?.asiste === false) {
      const caja = crear('label', 'motivo');
      const input = crear('input');
      input.placeholder = 'Motivo (opcional): enfermo, examen…';
      input.value = m.motivo ?? '';
      input.setAttribute('aria-label', 'Motivo de la falta de ' + j.nombre_apellidos);
      input.addEventListener('input', () => { m.motivo = input.value; marcarCambios(); });
      caja.appendChild(input);
      li.appendChild(caja);
    }
    ol.appendChild(li);
  }
  pintarRecuento();
}

function marcar(id, asiste) {
  const previa = estado.marcas.get(id);
  estado.marcas.set(id, { asiste, motivo: asiste ? '' : previa?.motivo ?? '' });
  marcarCambios();
  pintarLista();
  if (!asiste) document.querySelector(`.fila:nth-child(${estado.jugadores.findIndex((j) => j.id_jugador === id) + 1}) .motivo input`)?.focus();
}

$('todos-presentes').addEventListener('click', () => {
  for (const j of estado.jugadores) if (!estado.marcas.has(j.id_jugador)) estado.marcas.set(j.id_jugador, { asiste: true, motivo: '' });
  marcarCambios();
  pintarLista();
});

function marcarCambios() { estado.guardadas = false; pintarRecuento(); }

function pintarRecuento() {
  const total = estado.jugadores.length;
  const marcados = [...estado.marcas.values()];
  const presentes = marcados.filter((m) => m.asiste).length;
  const sinMarcar = total - estado.jugadores.filter((j) => estado.marcas.has(j.id_jugador)).length;
  const r = $('recuento');
  r.innerHTML = '';
  r.append(crear('span', 'num', presentes), ` de ${total} presentes`);
  if (sinMarcar) r.append(crear('span', 'ayuda', ` · faltan ${sinMarcar} por marcar`));
  const e = $('estado-dia');
  e.textContent = estado.guardadas ? '✓ Lista guardada' : estado.entrenamiento ? 'Cambios sin guardar' : 'Sin pasar lista';
  e.className = 'estado-dia' + (estado.guardadas ? ' guardado' : '');
  if (!estado.marcas.size && !estado.entrenamiento) e.textContent = 'Sin pasar lista';
  $('guardar-lista').disabled = !total || sinMarcar > 0 || estado.guardadas;
}

$('guardar-lista').addEventListener('click', async () => {
  const boton = $('guardar-lista');
  boton.disabled = true;
  // 1. El entrenamiento de ese día (si no existe, se crea)
  if (!estado.entrenamiento) {
    const { data, error } = await db.from('entrenamiento').insert({ id_equipo: estado.equipo.id_equipo, fecha: estado.dia })
      .select('id_entrenamiento').single();
    if (error) { boton.disabled = false; return aviso(explicarError(error), 'error'); }
    estado.entrenamiento = data.id_entrenamiento;
  }
  // 2. La asistencia de cada jugador (si ya estaba, se sustituye)
  const filas = estado.jugadores.map((j) => {
    const m = estado.marcas.get(j.id_jugador);
    return { id_entrenamiento: estado.entrenamiento, id_jugador: j.id_jugador, asiste: m.asiste, motivo: m.asiste ? null : (m.motivo?.trim() || null) };
  });
  const { error } = await db.from('asistencia').upsert(filas, { onConflict: 'id_entrenamiento,id_jugador' });
  if (error) { boton.disabled = false; return aviso(explicarError(error), 'error'); }
  estado.guardadas = true;
  pintarRecuento();
  aviso('Lista guardada');
});

// ---------------------------------------------------------------------
// RESUMEN DE UN EQUIPO (lo usan el técnico y el director)
// ---------------------------------------------------------------------
async function datosEquipo(idEquipo) {
  const { data: ents, error } = await db.from('entrenamiento')
    .select('id_entrenamiento, fecha, asistencia(id_jugador, asiste, motivo)')
    .eq('id_equipo', idEquipo).order('fecha', { ascending: false });
  if (error) throw error;
  return ents;
}

async function pintarResumen(caja, equipo, jugadores, { soloLectura = false } = {}) {
  caja.innerHTML = '';
  caja.appendChild(crear('p', 'ayuda', 'Cargando…'));
  let ents;
  try { ents = await datosEquipo(equipo.id_equipo); } catch (e) { caja.innerHTML = ''; return caja.appendChild(crear('p', 'mensaje', explicarError(e))); }
  caja.innerHTML = '';

  const todas = ents.flatMap((e) => e.asistencia);
  const pct = porcentaje(todas);
  const faltas = todas.filter((a) => !a.asiste);
  const cifras = crear('div', 'cifras');
  const cifra = (valor, etiqueta) => { const c = crear('div', 'cifra'); c.append(crear('span', 'valor', valor), crear('span', 'etiqueta', etiqueta)); return c; };
  cifras.append(
    cifra(pct == null ? '–' : pct + ' %', 'asistencia media'),
    cifra(ents.filter((e) => e.asistencia.length).length, 'entrenamientos con lista'),
    cifra(faltas.length, `faltas (${faltas.filter((f) => f.motivo).length} con motivo)`),
  );
  caja.appendChild(cifras);

  if (!ents.length) {
    caja.appendChild(crear('p', 'vacio-texto', soloLectura ? 'Este equipo aún no ha pasado lista.' : 'Cuando pases lista, aquí verás el resumen.'));
    return;
  }

  const col = crear('div', 'dos-col');
  // Por jugador
  const izq = crear('div');
  izq.appendChild(crear('h2', 'seccion', 'Por jugador'));
  const tabla = crear('table', 'tabla');
  tabla.innerHTML = '<thead><tr><th>Jugador</th><th>Asistencia</th><th class="num ocultar-movil">Faltas</th><th class="ocultar-movil">Última falta</th></tr></thead>';
  const tbody = crear('tbody');
  const filas = jugadores.map((j) => {
    const suyas = ents.flatMap((e) => e.asistencia.filter((a) => a.id_jugador === j.id_jugador).map((a) => ({ ...a, fecha: e.fecha })));
    return { j, suyas, pct: porcentaje(suyas) };
  }).sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101));
  for (const { j, suyas, pct: p } of filas) {
    const tr = crear('tr');
    const ultima = suyas.find((a) => !a.asiste);   // vienen de la más reciente a la más antigua
    const tdNombre = crear('td');
    tdNombre.append(crear('span', 'nombre', (j.dorsal != null ? j.dorsal + ' · ' : '') + j.nombre_apellidos));
    const tdPct = crear('td'); tdPct.appendChild(barraPct(p));
    const tdFaltas = crear('td', 'num ocultar-movil', suyas.filter((a) => !a.asiste).length);
    const tdUltima = crear('td', 'ocultar-movil', ultima ? fechaCorta(ultima.fecha) + (ultima.motivo ? ' · ' + ultima.motivo : '') : '—');
    tr.append(tdNombre, tdPct, tdFaltas, tdUltima);
    tbody.appendChild(tr);
  }
  tabla.appendChild(tbody);
  izq.appendChild(tabla);
  izq.appendChild(crear('p', 'leyenda', 'Ordenados de menos a más asistencia. Verde: 85 % o más · ámbar: 70–84 % · rojo: menos del 70 %.'));

  // Historial de entrenamientos
  const der = crear('div');
  der.appendChild(crear('h2', 'seccion', 'Entrenamientos'));
  const nombreDe = new Map(jugadores.map((j) => [j.id_jugador, j.nombre_apellidos]));
  const ul = crear('ul', 'historial');
  for (const e of ents.slice(0, 30)) {
    const li = crear('li');
    const presentes = e.asistencia.filter((a) => a.asiste).length;
    const cab = crear('div', 'cab');
    cab.append(crear('span', null, fechaCorta(e.fecha)), crear('span', null, `${presentes}/${e.asistencia.length}`));
    li.appendChild(cab);
    const f = e.asistencia.filter((a) => !a.asiste);
    if (f.length) {
      const chips = crear('div', 'faltas');
      for (const a of f) chips.appendChild(crear('span', 'chip' + (a.motivo ? ' motivo-chip' : ''), (nombreDe.get(a.id_jugador) ?? 'Jugador') + (a.motivo ? ' · ' + a.motivo : '')));
      li.appendChild(chips);
    }
    if (!soloLectura) {
      li.style.cursor = 'pointer';
      li.title = 'Abrir la lista de este día';
      li.addEventListener('click', () => { estado.dia = e.fecha; mostrarPestana('lista'); });
    }
    ul.appendChild(li);
  }
  der.appendChild(ul);
  col.append(izq, der);
  caja.appendChild(col);
}

// ---------------------------------------------------------------------
// DIRECTOR DEPORTIVO (solo mira)
// ---------------------------------------------------------------------
async function cargarDirector() {
  $('titulo').textContent = 'Todo el club';
  $('director-club').hidden = false;
  $('director-equipo').hidden = true;
  const [eqs, ents] = await Promise.all([
    db.from('equipo').select('id_equipo, nombre, categoria, temporada, lleva(usuario(nombre)), jugador(count)').order('nombre'),
    db.from('entrenamiento').select('id_equipo, fecha, asistencia(asiste)'),
  ]);
  if (eqs.error || ents.error) return aviso(explicarError(eqs.error ?? ents.error), 'error');
  estado.equipos = eqs.data;

  const todas = ents.data.flatMap((e) => e.asistencia);
  const hace30 = sumarDias(hoyISO(), -30);
  const mes = ents.data.filter((e) => e.fecha >= hace30).flatMap((e) => e.asistencia);
  const cifras = $('cifras-club');
  cifras.innerHTML = '';
  const cifra = (valor, etiqueta) => { const c = crear('div', 'cifra'); c.append(crear('span', 'valor', valor), crear('span', 'etiqueta', etiqueta)); return c; };
  const p = porcentaje(todas), pm = porcentaje(mes);
  cifras.append(
    cifra(eqs.data.length, 'equipos'),
    cifra(eqs.data.reduce((s, e) => s + (e.jugador?.[0]?.count ?? 0), 0), 'jugadores'),
    cifra(p == null ? '–' : p + ' %', 'asistencia de la temporada'),
    cifra(pm == null ? '–' : pm + ' %', 'asistencia últimos 30 días'),
  );

  const zona = $('tarjetas-equipos');
  zona.innerHTML = '';
  if (!eqs.data.length) zona.appendChild(crear('p', 'vacio-texto', 'Todavía no hay equipos. Aparecerán aquí cuando el cuerpo técnico los cree.'));
  for (const e of eqs.data) {
    const suyos = ents.data.filter((x) => x.id_equipo === e.id_equipo);
    const pct = porcentaje(suyos.flatMap((x) => x.asistencia));
    const ultimo = suyos.map((x) => x.fecha).sort().at(-1);
    const t = crear('button', 'tarjeta');
    t.type = 'button';
    const tecnicos = e.lleva.map((l) => l.usuario?.nombre).filter(Boolean).join(', ') || 'Sin técnico';
    t.append(
      crear('h3', null, e.nombre),
      crear('p', 'sub', [e.categoria, e.temporada].filter(Boolean).join(' · ') + ' · ' + (e.jugador?.[0]?.count ?? 0) + ' jugadores'),
      barraPct(pct),
      crear('p', 'sub', tecnicos + (ultimo ? ' · último entreno: ' + fechaCorta(ultimo) : ' · sin entrenos')),
    );
    t.addEventListener('click', () => abrirEquipoDirector(e));
    zona.appendChild(t);
  }
}

async function abrirEquipoDirector(e) {
  $('director-club').hidden = true;
  $('director-equipo').hidden = false;
  $('titulo').textContent = e.nombre;
  const caja = $('detalle-equipo');
  caja.innerHTML = '';
  const tecnicos = e.lleva.map((l) => l.usuario?.nombre).filter(Boolean).join(', ') || 'Sin técnico';
  caja.appendChild(crear('p', 'detalle-sub', [e.categoria, e.temporada, 'Técnicos: ' + tecnicos].filter(Boolean).join(' · ')));
  const { data: jugadores, error } = await db.from('jugador').select('id_jugador, nombre_apellidos, dorsal').eq('id_equipo', e.id_equipo).order('dorsal', { nullsFirst: false });
  if (error) return caja.appendChild(crear('p', 'mensaje', explicarError(error)));
  const resumen = crear('div');
  caja.appendChild(resumen);
  await pintarResumen(resumen, e, jugadores, { soloLectura: true });
  window.scrollTo({ top: 0 });
}

$('volver-club').addEventListener('click', cargarDirector);
