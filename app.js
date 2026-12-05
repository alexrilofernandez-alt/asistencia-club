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

// Icono del dibujo de index.html (ej.: icono('si'))
function icono(nombre, clase = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', ('i ' + clase).trim());
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + nombre);
  svg.appendChild(use);
  return svg;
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
  if (/already registered|already exists/i.test(t)) return 'Ya hay una cuenta con ese email. Pulsa «Entrar».';
  if (/signup.*disabled|Signups not allowed/i.test(t)) return 'Ahora mismo no se pueden crear cuentas. Pregunta al director deportivo.';
  if (/Password should be/i.test(t)) return 'La contraseña tiene que tener al menos 6 caracteres.';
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
  for (const v of ['login', 'perfil', 'app', 'jugadores', 'club']) $('vista-' + v).hidden = v !== vista;
  window.scrollTo(0, 0);
}

// Pantallas secundarias (Jugadores, Club): se abren encima de la principal y
// el botón "atrás" del móvil vuelve a la principal.
function abrirPantalla(vista) {
  history.pushState({ vista }, '');
  mostrar(vista);
}
window.addEventListener('popstate', () => { if (estado.usuario) mostrar('app'); });
document.querySelectorAll('[data-volver]').forEach((b) => b.addEventListener('click', () => history.back()));

const esDirector = () => estado.usuario?.rol === 'director';

// ---------------------------------------------------------------------
// ENTRAR Y SALIR
// ---------------------------------------------------------------------
// Entrar o crear cuenta (el mismo formulario, con un campo más al crearla)
let creandoCuenta = false;
function pintarModoLogin() {
  $('campo-repetir').hidden = !creandoCuenta;
  $('form-login').elements.password2.required = creandoCuenta;
  $('form-login').elements.password.autocomplete = creandoCuenta ? 'new-password' : 'current-password';
  $('boton-login').textContent = creandoCuenta ? 'Crear cuenta' : 'Entrar';
  $('titulo-login').textContent = creandoCuenta ? 'Nueva cuenta' : 'Asistencia';
  $('cambiar-modo').textContent = creandoCuenta ? 'Ya tengo cuenta' : 'Crear cuenta';
  mensaje('mensaje-login', '');
}
$('cambiar-modo').addEventListener('click', () => { creandoCuenta = !creandoCuenta; pintarModoLogin(); });

$('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = $('boton-login');
  const { email, password, password2 } = datos(e.target);
  if (creandoCuenta && password !== password2) return mensaje('mensaje-login', 'Las contraseñas no coinciden.');
  boton.disabled = true;
  const { data, error } = creandoCuenta
    ? await db.auth.signUp({ email, password })
    : await db.auth.signInWithPassword({ email, password });
  boton.disabled = false;
  if (error) return mensaje('mensaje-login', explicarError(error));
  if (creandoCuenta && !data.session) {
    creandoCuenta = false;
    pintarModoLogin();
    mensaje('mensaje-login', 'Cuenta creada. Confírmala desde tu email.', 'ok');
  }
});

$('boton-salir').addEventListener('click', () => db.auth.signOut());
$('salir-perfil').addEventListener('click', () => db.auth.signOut());
$('salir-club').addEventListener('click', () => db.auth.signOut());

// Primera vez, en dos pasos: 1) nombre  2) código del club
function pasoPerfil(n) {
  $('form-nombre').hidden = n !== 1;
  $('form-perfil').hidden = n !== 2;
  mensaje('mensaje-perfil', '');
  (n === 1 ? $('form-nombre').elements.nombre : $('form-perfil').elements.codigo).focus();
}
$('form-nombre').addEventListener('submit', (e) => { e.preventDefault(); pasoPerfil(2); });
$('volver-nombre').addEventListener('click', () => pasoPerfil(1));

$('form-perfil').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { codigo } = datos(e.target);
  const { nombre } = datos($('form-nombre'));
  const { error } = await db.rpc('crear_perfil', { p_nombre: nombre, p_codigo: codigo });
  if (error) {
    return mensaje('mensaje-perfil', /c[oó]digo/i.test(error.message ?? '')
      ? 'Código incorrecto'
      : explicarError(error));
  }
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
  const { data: u, error } = await db.from('usuario').select('id_usuario, nombre, rol, id_club, club(nombre, codigo)').eq('id_usuario', user.id).maybeSingle();
  if (error) { mostrar('login'); return mensaje('mensaje-login', explicarError(error)); }
  if (!u) { mostrar('perfil'); return pasoPerfil(1); }

  estado.usuario = u;
  $('nombre-club').textContent = u.club?.nombre ?? '';
  $('rol').textContent = u.rol === 'director' ? 'Director deportivo' : 'Cuerpo técnico';
  mostrar('app');
  // Director: en vez de "Salir", el escudo que abre la pantalla del club
  // (nombre del club, código para entrenadores y salir)
  $('boton-salir').hidden = u.rol === 'director';
  $('abrir-club').hidden = u.rol !== 'director';
  $('codigo-valor').textContent = u.club?.codigo ?? '';
  $('club-nombre-grande').textContent = u.club?.nombre ?? '';
  // Si el club aún se llama "Mi club", se le pide al director que le ponga nombre
  if (u.rol === 'director' && (u.club?.nombre ?? 'Mi club') === 'Mi club') abrirNombreClub();
  await cargarEquipos();
}

// ---------------------------------------------------------------------
// EQUIPOS
// Técnico: los suyos. Director: todos los del club (solo mirar).
// Las reglas de seguridad de la base de datos deciden qué equipos llegan.
// ---------------------------------------------------------------------
async function cargarEquipos(elegir = null) {
  const { data, error } = await db.from('equipo').select('id_equipo, nombre, categoria').order('nombre');
  if (error) return aviso(explicarError(error), 'error');
  estado.equipos = data;

  const guardado = Number(localStorageSeguro('equipo'));
  const id = elegir ?? (data.some((e) => e.id_equipo === guardado) ? guardado : data[0]?.id_equipo);

  $('sin-equipos').hidden = data.length > 0;
  $('panel-lista').hidden = data.length === 0;
  $('gestion').hidden = data.length === 0 || esDirector();
  if (!data.length) {
    estado.equipo = null;
    $('titulo').textContent = 'Hola, ' + estado.usuario.nombre.split(' ')[0];
    $('boton-primer-equipo').hidden = esDirector();
    pintarListaEquipos();
    return;
  }
  await elegirEquipo(id);
}

function pintarListaEquipos() {
  const nav = $('lista-equipos');
  nav.innerHTML = '';
  for (const e of estado.equipos) {
    const b = crear('button', e.id_equipo === estado.equipo?.id_equipo ? 'activo' : '', e.nombre);
    b.type = 'button';
    b.addEventListener('click', () => elegirEquipo(e.id_equipo));
    nav.appendChild(b);
  }
  if (estado.equipos.length && !esDirector()) {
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
  pintarPlantilla();
  await cargarDia();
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
  await cargarEquipos(id);
  abrirJugadores();
  aviso('Equipo creado');
});

$('borrar-equipo').addEventListener('click', async () => {
  const e = estado.equipo;
  if (!confirm(`¿Borrar ${e.nombre}? Se borrarán sus jugadores y todas sus listas. No se puede deshacer.`)) return;
  const { error } = await db.from('equipo').delete().eq('id_equipo', e.id_equipo);
  if (error) return aviso(explicarError(error), 'error');
  history.back();
  await cargarEquipos();
  aviso('Equipo borrado');
});

// ---------------------------------------------------------------------
// JUGADORES (solo técnico, en su propia pantalla)
// ---------------------------------------------------------------------
function abrirJugadores() {
  $('jugadores-equipo').textContent = estado.equipo?.nombre ?? '';
  mensaje('mensaje-jugador', '');
  abrirPantalla('jugadores');
  if (!estado.jugadores.length) $('form-jugador').elements.nombre_apellidos.focus();
}
$('gestion').addEventListener('click', abrirJugadores);
$('lista-vacia-boton').addEventListener('click', abrirJugadores);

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
    const quitar = crear('button', 'quitar');
    quitar.type = 'button';
    quitar.setAttribute('aria-label', 'Quitar a ' + j.nombre_apellidos);
    quitar.appendChild(icono('papelera'));
    quitar.addEventListener('click', () => quitarJugador(j));
    li.append(crear('span', 'dorsal', j.dorsal ?? '–'), crear('span', 'nombre', j.nombre_apellidos), quitar);
    ul.appendChild(li);
  }
  $('plantilla-vacia').hidden = estado.jugadores.length > 0;
  $('contador-jugadores').textContent = estado.jugadores.length || '';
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
  pintarLista();
});

async function quitarJugador(j) {
  if (!confirm(`¿Quitar a ${j.nombre_apellidos}? Se borrará también su asistencia.`)) return;
  const { error } = await db.from('jugador').delete().eq('id_jugador', j.id_jugador);
  if (error) return aviso(explicarError(error), 'error');
  estado.marcas.delete(j.id_jugador);
  await cargarJugadores();
  pintarPlantilla();
  pintarLista();
}

// ---------------------------------------------------------------------
// LA LISTA DEL DÍA
// El técnico la pasa; el director la ve (quién fue y quién no).
// ---------------------------------------------------------------------
$('dia-anterior').addEventListener('click', () => { estado.dia = sumarDias(estado.dia, -1); cargarDia(); });
$('dia-siguiente').addEventListener('click', () => { estado.dia = sumarDias(estado.dia, 1); cargarDia(); });

async function cargarDia() {
  const f = aFecha(estado.dia);
  const semana = f.toLocaleDateString('es-ES', { weekday: 'long' });
  $('dia-semana').textContent = estado.dia === hoyISO() ? 'Hoy, ' + semana : semana;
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
  const director = esDirector();
  const vacia = $('lista-vacia');
  vacia.hidden = true;
  $('lista-vacia-boton').hidden = true;
  $('todos-presentes').hidden = director;
  $('barra-guardar').hidden = director;

  const iconoVacio = $('lista-vacia-icono').firstElementChild;
  if (!estado.jugadores.length) {
    vacia.hidden = false;
    iconoVacio.setAttribute('href', '#i-equipo');
    $('lista-vacia-texto').textContent = 'Sin jugadores';
    $('lista-vacia-boton').hidden = director;
  } else if (director && !estado.marcas.size) {
    vacia.hidden = false;
    iconoVacio.setAttribute('href', '#i-sin-lista');
    $('lista-vacia-texto').textContent = 'Sin lista';
  }

  const jugadores = director && !estado.marcas.size ? [] : estado.jugadores;
  for (const j of jugadores) {
    const m = estado.marcas.get(j.id_jugador);
    const li = crear('li', 'fila' + (m?.asiste === true ? ' va' : m?.asiste === false ? ' no-va' : ''));
    li.append(crear('span', 'dorsal', j.dorsal ?? '–'), crear('span', 'nombre', j.nombre_apellidos));

    if (director) {
      const sello = crear('span', 'sello ' + (m?.asiste ? 'si' : m ? 'no' : 'nada'));
      sello.setAttribute('aria-label', m?.asiste ? 'Va' : m ? 'No va' : 'Sin marcar');
      sello.appendChild(m ? icono(m.asiste ? 'si' : 'no') : crear('span', '', '–'));
      li.appendChild(sello);
      if (m && !m.asiste && m.motivo) li.appendChild(crear('span', 'motivo-texto', m.motivo));
    } else {
      const marcas = crear('div', 'marcas');
      const si = crear('button', 'marca si', '✓');
      const no = crear('button', 'marca no', '✗');
      si.type = no.type = 'button';
      si.setAttribute('aria-label', 'Va');
      no.setAttribute('aria-label', 'No va');
      si.setAttribute('aria-pressed', m?.asiste === true);
      no.setAttribute('aria-pressed', m?.asiste === false);
      si.addEventListener('click', () => marcar(j.id_jugador, true));
      no.addEventListener('click', () => marcar(j.id_jugador, false));
      marcas.append(si, no);
      li.appendChild(marcas);
      if (m?.asiste === false) {
        const caja = crear('label', 'motivo');
        const input = crear('input');
        input.placeholder = 'Motivo (opcional)';
        input.value = m.motivo ?? '';
        input.setAttribute('aria-label', 'Motivo de la falta de ' + j.nombre_apellidos);
        input.addEventListener('input', () => { m.motivo = input.value; marcarCambios(); });
        caja.appendChild(input);
        li.appendChild(caja);
      }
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
  const marcados = estado.jugadores.filter((j) => estado.marcas.has(j.id_jugador));
  const van = marcados.filter((j) => estado.marcas.get(j.id_jugador).asiste).length;
  const noVan = marcados.length - van;
  const sinMarcar = total - marcados.length;

  const e = $('estado-dia');
  if (esDirector()) {
    e.className = 'estado-dia cuenta';
    e.innerHTML = '';
    if (estado.marcas.size) {
      e.setAttribute('aria-label', `${van} van, ${noVan} no van`);
      e.append(crear('span', 'cuenta-si'), crear('span', 'cuenta-no'));
      e.firstChild.append(icono('si'), String(van));
      e.lastChild.append(icono('no'), String(noVan));
    }
    return;
  }
  const r = $('recuento');
  r.innerHTML = '';
  r.append(crear('span', 'num', van), ` de ${total} van`);
  if (sinMarcar) r.append(crear('span', 'ayuda', ` · faltan ${sinMarcar} por marcar`));
  e.textContent = estado.guardadas ? '✓ Lista guardada' : estado.marcas.size ? 'Sin guardar' : 'Sin pasar lista';
  e.className = 'estado-dia' + (estado.guardadas ? ' guardado' : '');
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
  // 2. Quién va y quién no (si ya estaba guardado, se sustituye)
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

// Compartir el código del club (director)
$('compartir-codigo').addEventListener('click', async () => {
  const codigo = estado.usuario?.club?.codigo;
  const texto = `Para pasar lista en la app de asistencia del club: entra en ${location.origin}, pulsa «Crear cuenta» y, cuando te lo pida, escribe el código del club: ${codigo}`;
  try {
    if (navigator.share) return await navigator.share({ text: texto });
    await navigator.clipboard.writeText(texto);
    aviso('Copiado');
  } catch { /* el usuario canceló */ }
});

// Pantalla del club (solo director)
$('abrir-club').addEventListener('click', () => abrirPantalla('club'));

// Nombre del club (solo director)
function abrirNombreClub() {
  const n = estado.usuario?.club?.nombre;
  $('form-club').elements.nombre.value = n && n !== 'Mi club' ? n : '';
  mensaje('mensaje-club', '');
  $('dialogo-club').showModal();
}
$('editar-club').addEventListener('click', abrirNombreClub);
$('form-club').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { nombre } = datos(e.target);
  const { error } = await db.rpc('cambiar_nombre_club', { p_nombre: nombre });
  if (error) return mensaje('mensaje-club', explicarError(error));
  estado.usuario.club.nombre = nombre;
  $('nombre-club').textContent = nombre;
  $('club-nombre-grande').textContent = nombre;
  $('dialogo-club').close();
  aviso('Guardado');
});
