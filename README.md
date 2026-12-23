# Centros sanitarios y farmacias de Castilla y León

Buscador web interactivo para localizar hospitales, centros de salud, consultorios, otros centros sanitarios y farmacias de Castilla y León usando datos abiertos oficiales.

<!-- Sustituye esta ruta cuando añadas tu captura en docs/captura.png -->
![Vista previa del buscador de centros sanitarios y farmacias de Castilla y León](docs/captura.png)

## Funcionalidades principales

- **Mapa interactivo** con Leaflet (renderizado en Canvas para manejar miles de puntos con fluidez) y mapa base **CARTO Positron** con alternativa automática a OpenStreetMap.
- **Filtros combinados** por provincia, localidad (dinámica según provincia) y tipo de centro, ocultando por defecto la categoría *"Otro centro"* para reducir ruido.
- **Búsqueda en tiempo real** (con *debounce* y normalización sin tildes) por nombre, dirección, código postal, localidad, municipio o especialidad/finalidad asistencial.
- **Modo "Cerca de mí"** mediante Geolocation API (`navigator.geolocation`), cálculo de distancia con la **fórmula de Haversine**, ordenación de más cercano a más lejano, marcador diferenciado para la posición del usuario, distancias formateadas en lista y popups (`m` / `km`) y botón para desactivar el modo cercanía.
- **Accesibilidad y rendimiento**: navegación por teclado, enlace para saltar a resultados, regiones `aria-live="polite"` / `role="status"`, construcción segura del DOM con `textContent` (sin `innerHTML`), diseño *responsive* y progreso de carga.

## Fuente de datos y geocodificación de farmacias

Los datos provienen en directo de la **API Explore v2.1 (Opendatasoft)** del portal de datos abiertos de la [Junta de Castilla y León](https://analisis.datosabiertos.jcyl.es/):

- `registro-de-centros-sanitarios-de-castilla-y-leon` (incluye coordenadas geográficas).
- `registro-de-establecimientos-farmaceuticos-de-castilla-y-leon` (sin coordenadas en la fuente original).

Para evitar depender de geocodificación en el navegador y permitir que la app sea 100 % estática, las farmacias se geocodifican offline con [scripts/geocodificar-farmacias.ps1](scripts/geocodificar-farmacias.ps1) usando **CartoCiudad (IGN España)** y se almacenan con caché incremental en [data/farmacias-coords.json](data/farmacias-coords.json) (123,7 KB):

- **1.587 / 1.588 farmacias ubicadas (99,94 %):**
  - Portal exacto: **1.226** (77,2 %)
  - Calle: **269** (16,9 %)
  - Localidad: **92** (5,8 %)
- **Validación estricta:** cada respuesta se valida comprobando `comunidadAutonomaCode = "07"`, el `provinceCode` exacto de la provincia y un *bounding box* de Castilla y León. Esto evitó falsos positivos de CartoCiudad en otras comunidades autónomas (Galicia, Andalucía, Navarra, Asturias y Badajoz).
- **Caso excluido (`24-E1-00284`, Candín, León):** único registro sin ubicar automáticamente; el municipio cambió oficialmente su nombre a *Valle de Ancares* en 2023 y las búsquedas por `Candín` devolvían localidades homónimas de otras provincias, por lo que se descartaron y se muestra en la lista como `"sin ubicación en mapa"`.
- Cuando la precisión es de `calle` o `localidad`, la interfaz y los popups muestran un aviso explícito de ubicación aproximada.

## Hallazgos de calidad de datos

Durante la integración y limpieza se detectaron y manejaron varias particularidades reales del catálogo abierto:

- **5 centros sanitarios** tienen `no_de_registro` y `tipo_de_centro` vacíos (por ejemplo, el *Consultorio de Atención Primaria de Gavilanes*).
- **35 farmacias** registran `numero = "0"` y **451** presentan `municipio != localidad` (pedanías y entidades menores); ambos campos se tienen en cuenta en la búsqueda y en la estrategia de geocodificación.
- **Direcciones con formatos irregulares** en farmacias: artículos entre paréntesis (`REGUERA (LA)`, `CAÑO (DEL)`), abreviaturas (`AVDA`, espacios dobles) y calles históricas renombradas.
- **Paginación limitada a 10.000 registros** en `/records` (el registro de centros supera los 10.500), por lo que [js/api.js](js/api.js) descarga ambos conjuntos directamente mediante `/exports/json` en paralelo.
- **Valores centinela** (`""`, `"0"`, `"null"`) normalizados a `null` y `finalidad_asistencial` separada por `#` limpiando entradas vacías.

## Cómo ejecutarlo en local

Al utilizar ES modules (`type="module"`) y `fetch`, conviene abrirlo desde un servidor local (no con `file://`):

1. Clona el repositorio y ábrelo en **VS Code**.
2. Instala la extensión **Live Server** y haz clic en *Go Live* sobre `index.html`.
   *(La geolocalización funciona en `localhost` / `127.0.0.1` y bajo HTTPS en producción.)*

Para actualizar el archivo de coordenadas de farmacias (PowerShell en Windows):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/geocodificar-farmacias.ps1
```

### Clave de CARTO (opcional)

En [js/map.js](js/map.js), la constante `CARTO_KEY` permite usar los mapas base **CARTO Positron** (puedes obtener una clave gratuita en [carto.com/basemaps/apikey](https://carto.com/basemaps/apikey/) y restringirla a tu dominio en su panel). Si se deja vacía (`const CARTO_KEY = ''`), la aplicación usa automáticamente **OpenStreetMap** como mapa base.

## Tecnologías usadas

- HTML5 semántico, CSS3 (Grid, Flexbox, variables CSS, *mobile-first*)
- JavaScript vanilla (ES modules, `fetch`, `Promise.allSettled`, Geolocation API)
- [Leaflet 1.9.4](https://leafletjs.com/) + CARTO Positron / OpenStreetMap
- PowerShell + API de geocodificación [CartoCiudad (IGN)](https://www.cartociudad.es/)

## Estructura del proyecto

```text
├── index.html                        # Estructura principal y arranque de módulos
├── css/
│   └── style.css                     # Estilos editoriales y diseño responsive
├── js/
│   ├── api.js                        # Descarga, validación y normalización de datos
│   ├── filters.js                    # Filtros, búsqueda, Haversine y geolocalización
│   └── map.js                        # Mapa Leaflet, marcadores, popups y capa de usuario
├── data/
│   └── farmacias-coords.json         # Caché de coordenadas geocodificadas de farmacias
├── scripts/
│   └── geocodificar-farmacias.ps1    # Script incremental de geocodificación con CartoCiudad
├── LICENSE                           # Licencia MIT para el código
└── README.md
```

## Atribución y licencia

- **Código:** distribuido bajo licencia [MIT](LICENSE).
- **Datos:** © Junta de Castilla y León — Portal de Datos Abiertos (`analisis.datosabiertos.jcyl.es`).
- **Geocodificación:** Instituto Geográfico Nacional (CartoCiudad).
- **Mapas base:** © colaboradores de OpenStreetMap y © CARTO.
