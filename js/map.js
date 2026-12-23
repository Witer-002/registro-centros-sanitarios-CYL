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

let mapa;
let capa; // grupo con los marcadores, para borrarlos de una vez

export function iniciarMapa(idElemento) {
  // preferCanvas dibuja los círculos en un canvas: mucho más rápido con miles
  mapa = L.map(idElemento, { preferCanvas: true }).setView([41.75, -4.7], 8);

  crearCapaBase().addTo(mapa);

  capa = L.layerGroup().addTo(mapa);
}

// Crea un elemento con texto. textContent nunca interpreta HTML (evita XSS)
function crear(etiqueta, texto) {
  const elemento = document.createElement(etiqueta);
  elemento.textContent = texto;
  return elemento;
}

function crearPopup(r) {
  const div = document.createElement('div');
  div.append(
    crear('strong', r.nombre ?? 'Sin nombre'),
    crear('p', CATEGORIAS[r.categoria].etiqueta),
    crear('p', [r.direccion, r.codigoPostal, r.localidad].filter(Boolean).join(', ')),
  );
  if (r.telefono) {
    const enlace = crear('a', `Llamar: ${r.telefono}`);
    enlace.href = `tel:${r.telefono.replace(/[^\d+]/g, '')}`;
    div.append(enlace);
  }
  return div;
}

// Sustituye los marcadores actuales por los de la lista recibida
export function pintarMarcadores(registros) {
  capa.clearLayers();

  for (const r of registros) {
    if (!r.posicion) continue;
    const { color, radio } = CATEGORIAS[r.categoria];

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
}

// Centra el mapa en un registro y abre su ficha
export function mostrarEnMapa(r) {
  mapa.setView([r.posicion.lat, r.posicion.lon], 15);
  L.popup().setLatLng([r.posicion.lat, r.posicion.lon]).setContent(crearPopup(r)).openOn(mapa);
}
