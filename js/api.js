// js/api.js — Acceso a la API de datos abiertos de la Junta de Castilla y León

const CATALOGO = 'https://analisis.datosabiertos.jcyl.es/api/explore/v2.1/catalog/datasets';
const URL_CENTROS = `${CATALOGO}/registro-de-centros-sanitarios-de-castilla-y-leon`;
const URL_FARMACIAS = `${CATALOGO}/registro-de-establecimientos-farmaceuticos-de-castilla-y-leon`;

const TAM_PAGINA = 100;       // máximo por petición en /records
const LIMITE_RECORDS = 10000; // /records no permite pasar de offset + limit = 10000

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

// Descarga todos los registros de un conjunto de datos
async function descargarTodo(urlDataset, onProgreso) {
  const registros = [];
  let total = 0;

  do {
    const params = new URLSearchParams({ limit: TAM_PAGINA, offset: registros.length });
    const datos = await pedirJSON(`${urlDataset}/records?${params}`);

    if (!Array.isArray(datos.results)) {
      throw new ApiError('La respuesta no tiene el formato esperado.');
    }
    total = datos.total_count;

    // Si hay demasiados para paginar, se descarga la exportación completa
    if (total > LIMITE_RECORDS) {
      return pedirJSON(`${urlDataset}/exports/json`, 60000);
    }

    // Evita un bucle infinito si llega una página vacía antes de tiempo
    if (datos.results.length === 0) break;

    registros.push(...datos.results);
    onProgreso?.(registros.length, total);
  } while (registros.length < total);

  return registros;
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
    provincia: limpiar(c.provincia),
    telefono: limpiar(c.telefono),
    finalidades: c.finalidad_asistencial?.split('#').map((f) => f.trim()) ?? [],
    posicion: Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null,
  };
}

function normalizarFarmacia(f) {
  return {
    id: f.num_reg,
    nombre: limpiar(f.nombre_comercial),
    categoria: 'farmacia',
    tipo: 'FARMACIA',
    direccion: [f.calle, f.numero].map(limpiar).filter(Boolean).join(', ') || null,
    codigoPostal: limpiar(f.codigo_postal),
    localidad: limpiar(f.localidad),
    provincia: limpiar(f.provincia),
    telefono: limpiar(f.telefono),
    finalidades: [],
    posicion: null, // la fuente no incluye coordenadas
  };
}

// Carga las dos fuentes a la vez. Si una falla, se devuelve la otra.
export async function obtenerDatos({ onProgreso } = {}) {
  const fuentes = [
    { nombre: 'centros', url: URL_CENTROS, normalizar: normalizarCentro },
    { nombre: 'farmacias', url: URL_FARMACIAS, normalizar: normalizarFarmacia },
  ];

  const resultados = await Promise.allSettled(
    fuentes.map(async ({ nombre, url, normalizar }) => {
      const datos = await descargarTodo(url, (n, t) => onProgreso?.(nombre, n, t));
      return datos.map(normalizar);
    }),
  );

  const registros = resultados.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const errores = resultados.flatMap((r, i) =>
    r.status === 'rejected' ? [`${fuentes[i].nombre}: ${r.reason.message}`] : [],
  );

  return { registros, errores };
}