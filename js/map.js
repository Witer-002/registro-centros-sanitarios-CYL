// js/map.js — Mapa con Leaflet (L es la variable global que crea la librería)

export const CATEGORIAS = {
  hospital:     { etiqueta: 'Hospital',        color: '#a8383b', radio: 9 },
  centro_salud: { etiqueta: 'Centro de salud', color: '#245b7a', radio: 7 },
  consultorio:  { etiqueta: 'Consultorio',     color: '#6b527e', radio: 5 },
  farmacia:     { etiqueta: 'Farmacia',        color: '#2f6f4e', radio: 6 },
  otro:         { etiqueta: 'Otro centro',     color: '#6e7370', radio: 5 },
};

// Clave gratuita: https://carto.com/basemaps/apikey/ (sin ella se usa OpenStreetMap)
const CARTO_KEY = 'cb1_5un9_1_e7e0507499f957ba84f84eb1';

function crearCapaBase() {
  const osm = '&copy; colaboradores de OpenStreetMap';
  const datos = 'Datos: Junta de Castilla y León';

  if (!CARTO_KEY) {
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: `${osm} | ${datos}`,
    });
  }
  return L.tileLayer(
    `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`,
    { maxZoom: 20, attribution: `${osm} &copy; CARTO | ${datos}` },
  );
}

const RADIO_TIERRA_KM = 6371;
const MAX_CERCANOS_VISTA = 10; // resultados más cercanos para encuadrar el mapa
const VISTA_INICIAL = { centro: [41.75, -4.7], zoom: 8 };

let mapa;
let capa; // grupo con los marcadores de centros, para borrarlos de una vez
let capaUsuario = null; // marcador diferenciado de la posición del usuario

export function iniciarMapa(idElemento) {
  // preferCanvas dibuja los círculos en un canvas: mucho más rápido con miles
  mapa = L.map(idElemento, { preferCanvas: true }).setView(VISTA_INICIAL.centro, VISTA_INICIAL.zoom);

  crearCapaBase().addTo(mapa);

  capa = L.layerGroup().addTo(mapa);
}

// Formatea la distancia en metros (< 1 km) o en kilómetros con coma decimal
export function formatearDistancia(km) {
  if (!Number.isFinite(km)) return null;
  const metros = Math.round(km * 1000);
  if (metros < 1000) return `${metros} m`;
  return `${km.toFixed(1).replace('.', ',')} km`;
}

// Fórmula de Haversine: distancia en km entre dos coordenadas
export function calcularDistanciaKm(origen, destino) {
  if (!origen || !destino) return null;
  const { lat: lat1, lon: lon1 } = origen;
  const { lat: lat2, lon: lon2 } = destino;
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return null;

  const aRad = (grados) => (grados * Math.PI) / 180;
  const dLat = aRad(lat2 - lat1);
  const dLon = aRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aRad(lat1)) * Math.cos(aRad(lat2)) * Math.sin(dLon / 2) ** 2;

  return 2 * RADIO_TIERRA_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Crea un elemento con texto. textContent nunca interpreta HTML (evita XSS)
function crear(etiqueta, texto) {
  const elemento = document.createElement(etiqueta);
  elemento.textContent = texto;
  return elemento;
}

const NOTAS_PRECISION = {
  localidad: 'Ubicación aproximada (centro de la localidad)',
  calle: 'Ubicación aproximada (calle)',
};

function crearPopup(r) {
  const div = document.createElement('div');
  div.append(
    crear('strong', r.nombre ?? 'Sin nombre'),
    crear('p', CATEGORIAS[r.categoria].etiqueta),
    crear('p', [r.direccion, r.codigoPostal, r.localidad].filter(Boolean).join(', ')),
  );
  const distancia = formatearDistancia(r.distanciaKm);
  if (distancia) {
    const dist = crear('p', `A ${distancia} de ti`);
    dist.className = 'distancia-popup';
    div.append(dist);
  }
  if (NOTAS_PRECISION[r.precision]) {
    const nota = crear('p', NOTAS_PRECISION[r.precision]);
    nota.className = 'nota-popup';
    div.append(nota);
  }
  if (r.telefono) {
    const enlace = crear('a', `Llamar: ${r.telefono}`);
    enlace.href = `tel:${r.telefono.replace(/[^\d+]/g, '')}`;
    div.append(enlace);
  }
  return div;
}

// Dibuja o elimina el marcador de la posición actual del usuario
export function mostrarUbicacionUsuario(ubicacion) {
  if (capaUsuario) {
    mapa.removeLayer(capaUsuario);
    capaUsuario = null;
  }
  const leyendaUsuario = document.getElementById('leyenda-usuario');
  if (leyendaUsuario) leyendaUsuario.hidden = !ubicacion;

  if (!ubicacion || !Number.isFinite(ubicacion.lat) || !Number.isFinite(ubicacion.lon)) {
    mapa.closePopup(); // evita dejar abierto un popup con distancia obsoleta
    return;
  }

  const punto = [ubicacion.lat, ubicacion.lon];
  const halo = L.circleMarker(punto, {
    radius: 16,
    stroke: false,
    fillColor: '#a15c12',
    fillOpacity: 0.2,
    interactive: false,
  });
  const marca = L.circleMarker(punto, {
    radius: 7,
    color: '#fff',
    weight: 2.5,
    fillColor: '#a15c12',
    fillOpacity: 1,
  }).bindPopup(() => crear('strong', 'Tu ubicación'));

  capaUsuario = L.layerGroup([halo, marca]).addTo(mapa);
  halo.bringToFront();
  marca.bringToFront();
}

// Sustituye los marcadores actuales por los de la lista recibida
export function pintarMarcadores(
  registros,
  { ajustar = false, centrarCercanos = false, ubicacion = null, restaurarVista = false } = {},
) {
  capa.clearLayers();
  const puntos = [];

  for (const r of registros) {
    if (!r.posicion) continue;
    const { color, radio } = CATEGORIAS[r.categoria];
    puntos.push([r.posicion.lat, r.posicion.lon]);

    L.circleMarker([r.posicion.lat, r.posicion.lon], {
      radius: radio,
      color: '#fff', // borde blanco para destacar sobre el mapa
      fillColor: color,
      fillOpacity: 0.95,
      weight: 1.5,
    })
      .bindPopup(() => crearPopup(r)) // el popup solo se crea al abrirlo
      .addTo(capa);
  }

  // Mantiene el marcador del usuario visible por encima de los centros
  if (capaUsuario) {
    capaUsuario.eachLayer((m) => m.bringToFront?.());
  }

  if (centrarCercanos && ubicacion) {
    const cercanos = [[ubicacion.lat, ubicacion.lon], ...puntos.slice(0, MAX_CERCANOS_VISTA)];
    if (cercanos.length > 1) {
      mapa.fitBounds(cercanos, { padding: [40, 40], maxZoom: 15 });
    } else {
      mapa.setView([ubicacion.lat, ubicacion.lon], 13);
    }
  } else if (ajustar && puntos.length) {
    mapa.fitBounds(puntos, { padding: [30, 30], maxZoom: 15 });
  } else if (restaurarVista) {
    mapa.setView(VISTA_INICIAL.centro, VISTA_INICIAL.zoom);
  }
}

// Centra el mapa en un registro y abre su ficha
export function mostrarEnMapa(r) {
  if (window.matchMedia('(max-width: 799px)').matches) {
    document.getElementById('mapa')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  mapa.setView([r.posicion.lat, r.posicion.lon], 15);
  L.popup().setLatLng([r.posicion.lat, r.posicion.lon]).setContent(crearPopup(r)).openOn(mapa);
}
