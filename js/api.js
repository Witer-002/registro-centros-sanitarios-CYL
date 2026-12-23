// js/api.js — Acceso a la API de datos abiertos de la Junta de Castilla y León

const CATALOGO = 'https://analisis.datosabiertos.jcyl.es/api/explore/v2.1/catalog/datasets';
const URL_CENTROS = `${CATALOGO}/registro-de-centros-sanitarios-de-castilla-y-leon`;
const URL_FARMACIAS = `${CATALOGO}/registro-de-establecimientos-farmaceuticos-de-castilla-y-leon`;

const URL_COORDS_FARMACIAS = './data/farmacias-coords.json';

// Límites geográficos aproximados de Castilla y León para descartar coordenadas erróneas
const LIMITES_CYL = { latMin: 39.9, latMax: 43.4, lonMin: -7.2, lonMax: -1.7 };

function esCoordValida(lat, lon) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= LIMITES_CYL.latMin &&
    lat <= LIMITES_CYL.latMax &&
    lon >= LIMITES_CYL.lonMin &&
    lon <= LIMITES_CYL.lonMax
  );
}

// Error propio para mostrar mensajes comprensibles en la interfaz
export class ApiError extends Error {
  constructor(mensaje, opciones) {
    super(mensaje, opciones);
    this.name = 'ApiError';
  }
}

// Hace una petición y devuelve el JSON, traduciendo los fallos a ApiError
async function pedirJSON(url, msTimeout = 10000) {
  try {
    const respuesta = await fetch(url, { signal: AbortSignal.timeout(msTimeout) });

    // fetch no lanza error con un 404 o un 500: hay que comprobarlo
    if (!respuesta.ok) {
      throw new ApiError(`El servidor respondió con un error ${respuesta.status}.`);
    }
    return await respuesta.json();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error.name === 'TimeoutError') {
      throw new ApiError('El servidor tarda demasiado en responder.', { cause: error });
    }
    if (error instanceof SyntaxError) {
      throw new ApiError('La respuesta no es un JSON válido.', { cause: error });
    }
    throw new ApiError('No se pudo conectar. Revisa tu conexión.', { cause: error });
  }
}

// Descarga todos los registros de un conjunto de datos mediante la exportación JSON completa
async function descargarTodo(urlDataset) {
  const datos = await pedirJSON(`${urlDataset}/exports/json`, 60000);
  if (!Array.isArray(datos)) {
    throw new ApiError('La respuesta no tiene el formato esperado.');
  }
  return datos;
}

// Carga opcional de coordenadas pre-geocodificadas para farmacias
async function cargarCoordsFarmacias() {
  try {
    const respuesta = await fetch(URL_COORDS_FARMACIAS, { signal: AbortSignal.timeout(10000) });
    if (!respuesta.ok) return {};
    const datos = await respuesta.json();
    return datos && typeof datos === 'object' && !Array.isArray(datos) ? datos : {};
  } catch {
    return {};
  }
}

// Convierte los "sin dato" de la fuente (null, "", 0, "null") en null
function limpiar(valor) {
  const texto = String(valor ?? '').trim();
  return ['', '0', 'null'].includes(texto) ? null : texto;
}

function categoriaDe(tipo) {
  if (tipo?.startsWith('HOSPITAL')) return 'hospital';
  if (tipo === 'CENTROS DE ATENCION PRIMARIA: CENTROS DE SALUD') return 'centro_salud';
  if (tipo === 'CONSULTORIOS DE ATENCION PRIMARIA') return 'consultorio';
  return 'otro';
}

// Las dos funciones siguientes devuelven objetos con el mismo formato
function normalizarCentro(c) {
  const { lat, lon } = c.posicion ?? {};
  return {
    id: c.no_de_registro,
    nombre: limpiar(c.nombre_del_centro),
    categoria: categoriaDe(c.tipo_de_centro),
    tipo: limpiar(c.tipo_de_centro),
    direccion: limpiar(c.direccion),
    codigoPostal: limpiar(c.codigo_postal),
    localidad: limpiar(c.localidad),
    municipio: limpiar(c.localidad),
    provincia: limpiar(c.provincia),
    telefono: limpiar(c.telefono),
    finalidades: c.finalidad_asistencial?.split('#').map((f) => f.trim()).filter(Boolean) ?? [],
    posicion: esCoordValida(lat, lon) ? { lat, lon } : null,
    precision: esCoordValida(lat, lon) ? 'portal' : null,
  };
}

function normalizarFarmacia(f, coordsFarmacias) {
  const coord = coordsFarmacias[f.num_reg];
  const tieneCoord = coord && esCoordValida(coord.lat, coord.lon);
  return {
    id: f.num_reg,
    nombre: limpiar(f.nombre_comercial),
    categoria: 'farmacia',
    tipo: 'FARMACIA',
    direccion: [f.calle, f.numero].map(limpiar).filter(Boolean).join(', ') || null,
    codigoPostal: limpiar(f.codigo_postal),
    localidad: limpiar(f.localidad),
    municipio: limpiar(f.municipio),
    provincia: limpiar(f.provincia),
    telefono: limpiar(f.telefono),
    finalidades: [],
    posicion: tieneCoord ? { lat: coord.lat, lon: coord.lon } : null,
    precision: tieneCoord ? (coord.precision ?? 'calle') : null,
  };
}

// Carga las fuentes a la vez. Si una falla, se devuelve la otra.
export async function obtenerDatos({ onProgreso } = {}) {
  onProgreso?.('Descargando centros y farmacias…');
  const completados = [];

  const [resCentros, resFarmacias, resCoords] = await Promise.allSettled([
    descargarTodo(URL_CENTROS).then((datos) => {
      completados.push('centros');
      onProgreso?.(`Cargados ${completados.join(' y ')}…`);
      return datos;
    }),
    descargarTodo(URL_FARMACIAS).then((datos) => {
      completados.push('farmacias');
      onProgreso?.(`Cargados ${completados.join(' y ')}…`);
      return datos;
    }),
    cargarCoordsFarmacias(),
  ]);

  const coordsFarmacias = resCoords.status === 'fulfilled' ? resCoords.value : {};
  const registros = [];
  const errores = [];

  if (resCentros.status === 'fulfilled') {
    registros.push(...resCentros.value.map(normalizarCentro));
  } else {
    errores.push(`centros: ${resCentros.reason.message}`);
  }

  if (resFarmacias.status === 'fulfilled') {
    registros.push(...resFarmacias.value.map((f) => normalizarFarmacia(f, coordsFarmacias)));
  } else {
    errores.push(`farmacias: ${resFarmacias.reason.message}`);
  }

  return { registros, errores };
}