// js/filters.js — Filtros, buscador, geolocalización y lista de resultados
import { CATEGORIAS, calcularDistanciaKm, formatearDistancia } from './map.js';

const MAX_LISTA = 50; // pintar miles de elementos bloquearía la página

const ORDEN_CATEGORIA = {
  hospital: 0,
  centro_salud: 1,
  consultorio: 2,
  farmacia: 3,
  otro: 4,
};

// Minúsculas y sin tildes, para que "ávila" encuentre "AVILA"
const normalizar = (texto) =>
  (texto ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

const NOTAS_PRECISION_LISTA = {
  localidad: 'ubicación aproximada (localidad)',
  calle: 'ubicación aproximada (calle)',
};

// Función pura: no toca la página, así es fácil de probar
export function filtrar(registros, { provincia, localidad, categoria, texto, ubicacion = null }) {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean);

  const filtrados = registros.filter((r) => {
    // Sin categoría elegida se muestran todas menos "otro"
    if (categoria ? r.categoria !== categoria : r.categoria === 'otro') return false;
    if (provincia && normalizar(r.provincia) !== provincia) return false;
    if (localidad && normalizar(r.localidad) !== localidad) return false;
    if (!palabras.length) return true;

    const contenido = normalizar(
      [r.nombre, r.direccion, r.codigoPostal, r.localidad, r.municipio, ...r.finalidades].join(' '),
    );
    return palabras.every((p) => contenido.includes(p));
  });

  if (ubicacion) {
    return filtrados
      .map((r) => ({
        ...r,
        distanciaKm: r.posicion ? calcularDistanciaKm(ubicacion, r.posicion) : null,
      }))
      .sort((a, b) => {
        const aTiene = a.distanciaKm != null;
        const bTiene = b.distanciaKm != null;
        // Los registros sin coordenadas se envían al final
        if (aTiene !== bTiene) return aTiene ? -1 : 1;
        if (aTiene && a.distanciaKm !== b.distanciaKm) return a.distanciaKm - b.distanciaKm;
        const difCat = (ORDEN_CATEGORIA[a.categoria] ?? 9) - (ORDEN_CATEGORIA[b.categoria] ?? 9);
        if (difCat !== 0) return difCat;
        return (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es');
      });
  }

  return filtrados.sort((a, b) => {
    const difCat = (ORDEN_CATEGORIA[a.categoria] ?? 9) - (ORDEN_CATEGORIA[b.categoria] ?? 9);
    if (difCat !== 0) return difCat;
    return (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es');
  });
}

// Rellena un <select> sin duplicados y en orden alfabético
function rellenar(select, valores, textoTodos) {
  const opciones = new Map(valores.filter(Boolean).map((v) => [normalizar(v), v]));
  const ordenadas = [...opciones].sort((a, b) => a[1].localeCompare(b[1], 'es'));

  select.replaceChildren(
    new Option(textoTodos, ''),
    ...ordenadas.map(([valor, etiqueta]) => new Option(etiqueta, valor)),
  );
}

function crearElementoLista(r, onSeleccion) {
  const li = document.createElement('li');
  const nombre = r.nombre ?? 'Sin nombre';
  let titulo;
  li.style.setProperty('--color', CATEGORIAS[r.categoria].color);

  if (r.posicion) {
    // Un <button> se puede usar con teclado y lector de pantalla
    titulo = document.createElement('button');
    titulo.type = 'button';
    titulo.addEventListener('click', () => onSeleccion(r));
  } else {
    titulo = document.createElement('strong');
  }
  titulo.textContent = nombre;

  const cabecera = document.createElement('div');
  cabecera.className = 'cabecera-item';
  cabecera.append(titulo);

  const distancia = formatearDistancia(r.distanciaKm);
  if (distancia) {
    const etiquetaDist = document.createElement('span');
    etiquetaDist.className = 'distancia';
    etiquetaDist.textContent = distancia;
    cabecera.append(etiquetaDist);
  }

  const detalle = document.createElement('p');
  const partes = [CATEGORIAS[r.categoria].etiqueta, r.direccion, r.localidad, r.telefono];
  if (!r.posicion) {
    partes.push('sin ubicación en mapa');
  } else if (NOTAS_PRECISION_LISTA[r.precision]) {
    partes.push(NOTAS_PRECISION_LISTA[r.precision]);
  }
  detalle.textContent = partes.filter(Boolean).join(' · ');

  li.append(cabecera, detalle);
  return li;
}

const OPCIONES_GEO = {
  enableHighAccuracy: false,
  timeout: 10000,
  maximumAge: 60000,
};

function mensajeErrorGeo(error) {
  if (!error) return 'No se ha podido obtener tu ubicación.';
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return 'Permiso de ubicación denegado. Actívalo en tu navegador para usar "Cerca de mí".';
    case error.POSITION_UNAVAILABLE:
      return 'No se ha podido determinar tu ubicación en este momento.';
    case error.TIMEOUT:
      return 'La búsqueda de ubicación ha tardado demasiado. Inténtalo de nuevo.';
    default:
      return 'No se ha podido obtener tu ubicación.';
  }
}

export function iniciarFiltros(registros, { onCambio, onSeleccion, onUbicacion }) {
  const $ = (id) => document.getElementById(id);
  const [provincia, localidad, categoria, texto] =
    ['provincia', 'localidad', 'categoria', 'texto'].map($);
  const btnCerca = $('btn-cerca');
  const btnQuitarCerca = $('btn-quitar-cerca');
  const estadoUbicacion = $('estado-ubicacion');

  let primeraCarga = true;
  let ubicacionUsuario = null;
  let peticionGeoId = 0;

  function mostrarEstado(mensaje, tipo = '') {
    estadoUbicacion.textContent = mensaje;
    estadoUbicacion.dataset.tipo = tipo;
  }

  function actualizarLocalidades() {
    const enProvincia = registros.filter(
      (r) => !provincia.value || normalizar(r.provincia) === provincia.value,
    );
    rellenar(localidad, enProvincia.map((r) => r.localidad), 'Todas las localidades');
  }

  function aplicar({ centrarCercanos = false, restaurarVista = false } = {}) {
    const hayFiltros = Boolean(provincia.value || localidad.value || categoria.value || texto.value.trim());
    const resultado = filtrar(registros, {
      provincia: provincia.value,
      localidad: localidad.value,
      categoria: categoria.value,
      texto: texto.value,
      ubicacion: ubicacionUsuario,
    });

    $('resumen').textContent =
      `${resultado.length} resultados` +
      (ubicacionUsuario ? ' ordenados por cercanía' : '') +
      (resultado.length > MAX_LISTA ? ` (la lista muestra ${MAX_LISTA})` : '');
    $('lista').replaceChildren(
      ...resultado.slice(0, MAX_LISTA).map((r) => crearElementoLista(r, onSeleccion)),
    );
    onCambio(resultado, {
      ajustar: !primeraCarga && !centrarCercanos && hayFiltros,
      centrarCercanos,
      ubicacion: ubicacionUsuario,
      restaurarVista: restaurarVista && !hayFiltros,
    });
    primeraCarga = false;
    return resultado;
  }

  function activarCercania() {
    if (!window.isSecureContext) {
      mostrarEstado('La geolocalización requiere abrir la página con HTTPS o en localhost.', 'error');
      return;
    }
    if (!('geolocation' in navigator)) {
      mostrarEstado('Tu navegador no admite geolocalización.', 'error');
      return;
    }

    const idActual = ++peticionGeoId;
    btnCerca.disabled = true;
    mostrarEstado('Buscando tu ubicación…');

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (idActual !== peticionGeoId) return; // petición cancelada o superada
        btnCerca.disabled = false;

        if (!Number.isFinite(coords?.latitude) || !Number.isFinite(coords?.longitude)) {
          mostrarEstado('Se recibió una ubicación no válida.', 'error');
          return;
        }

        ubicacionUsuario = { lat: coords.latitude, lon: coords.longitude };
        btnCerca.setAttribute('aria-pressed', 'true');
        btnCerca.textContent = 'Actualizar ubicación';
        btnQuitarCerca.hidden = false;
        onUbicacion?.(ubicacionUsuario);

        const resultado = aplicar({ centrarCercanos: true });
        const primero = resultado.find((r) => r.distanciaKm != null);
        if (primero) {
          mostrarEstado(`Ordenado por cercanía (más cercano: ${formatearDistancia(primero.distanciaKm)}).`);
        } else {
          mostrarEstado('Ubicación activada, pero no hay resultados con coordenadas para los filtros actuales.');
        }
      },
      (error) => {
        if (idActual !== peticionGeoId) return;
        btnCerca.disabled = false;
        mostrarEstado(mensajeErrorGeo(error), 'error');
      },
      OPCIONES_GEO,
    );
  }

  function desactivarCercania() {
    peticionGeoId++; // descarta cualquier búsqueda en curso
    ubicacionUsuario = null;
    btnCerca.disabled = false;
    btnCerca.setAttribute('aria-pressed', 'false');
    btnCerca.textContent = 'Cerca de mí';
    btnQuitarCerca.hidden = true;
    mostrarEstado('Modo cercanía desactivado.');
    onUbicacion?.(null);
    aplicar({ restaurarVista: true });
  }

  rellenar(provincia, registros.map((r) => r.provincia), 'Todas las provincias');
  actualizarLocalidades();
  categoria.replaceChildren(
    new Option('Principales (sin "otros")', ''),
    ...Object.entries(CATEGORIAS).map(([valor, c]) => new Option(c.etiqueta, valor)),
  );

  provincia.addEventListener('change', () => {
    actualizarLocalidades();
    aplicar();
  });
  localidad.addEventListener('change', () => aplicar());
  categoria.addEventListener('change', () => aplicar());
  btnCerca.addEventListener('click', activarCercania);
  btnQuitarCerca.addEventListener('click', desactivarCercania);

  // Debounce: espera a que se deje de escribir antes de filtrar
  let temporizador;
  texto.addEventListener('input', () => {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => aplicar(), 250);
  });

  aplicar();
}
