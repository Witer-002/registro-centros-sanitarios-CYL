// js/filters.js — Filtros, buscador y lista de resultados
import { CATEGORIAS } from './map.js';

const MAX_LISTA = 50; // pintar miles de elementos bloquearía la página

// Minúsculas y sin tildes, para que "ávila" encuentre "AVILA"
const normalizar = (texto) =>
  (texto ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

// Función pura: no toca la página, así es fácil de probar
export function filtrar(registros, { provincia, localidad, categoria, texto }) {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean);

  return registros.filter((r) => {
    // Sin categoría elegida se muestran todas menos "otro"
    if (categoria ? r.categoria !== categoria : r.categoria === 'otro') return false;
    if (provincia && normalizar(r.provincia) !== provincia) return false;
    if (localidad && normalizar(r.localidad) !== localidad) return false;
    if (!palabras.length) return true;

    const contenido = normalizar([r.nombre, r.direccion, r.localidad, ...r.finalidades].join(' '));
    return palabras.every((p) => contenido.includes(p));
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

  const detalle = document.createElement('p');
  detalle.textContent = [CATEGORIAS[r.categoria].etiqueta, r.direccion, r.localidad, r.telefono]
    .filter(Boolean)
    .join(' · ');

  li.append(titulo, detalle);
  return li;
}

export function iniciarFiltros(registros, { onCambio, onSeleccion }) {
  const $ = (id) => document.getElementById(id);
  const [provincia, localidad, categoria, texto] =
    ['provincia', 'localidad', 'categoria', 'texto'].map($);

  function actualizarLocalidades() {
    const enProvincia = registros.filter(
      (r) => !provincia.value || normalizar(r.provincia) === provincia.value,
    );
    rellenar(localidad, enProvincia.map((r) => r.localidad), 'Todas las localidades');
  }

  function aplicar() {
    const resultado = filtrar(registros, {
      provincia: provincia.value,
      localidad: localidad.value,
      categoria: categoria.value,
      texto: texto.value,
    });

    $('resumen').textContent =
      `${resultado.length} resultados` +
      (resultado.length > MAX_LISTA ? ` (la lista muestra ${MAX_LISTA})` : '');
    $('lista').replaceChildren(
      ...resultado.slice(0, MAX_LISTA).map((r) => crearElementoLista(r, onSeleccion)),
    );
    onCambio(resultado);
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
  localidad.addEventListener('change', aplicar);
  categoria.addEventListener('change', aplicar);

  // Debounce: espera a que se deje de escribir antes de filtrar
  let temporizador;
  texto.addEventListener('input', () => {
    clearTimeout(temporizador);
    temporizador = setTimeout(aplicar, 250);
  });

  aplicar();
}
