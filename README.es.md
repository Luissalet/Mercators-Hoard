# Mercator's Hoard

Prepara, publica y vende lo que uno hace: lanzamientos con sus fotos, ficha, precio y archivos, calendario de publicaciones con sus resultados, catálogo, ventas, páginas con formulario de encargo, clientes y visitas.

[Read in English](README.md)

## Qué es

Mercator guarda todo en este equipo (`data/mercator.sqlite3` por defecto) y solo sale a internet para leer las cifras de los servicios que configures. No publica en ninguna red ni tienda: prepara lo que vas a subir y lleva la cuenta de lo que pasa después. La interfaz está en castellano, con varias secciones también en inglés, tiene tema oscuro y cabe en un móvil.

## Qué hace

**Lanzamientos** (`/lanzamientos`, también `/#lanzamientos`)
- Reúne en una misma ficha todo lo que hace falta para sacar algo a la venta: fotos y vídeos en orden, archivos que se venden, título, descripción, etiquetas, precio y publicaciones. Se empieza desde un producto del catálogo, una cosa de otra app, un archivo o un título.
- Dice qué falta (archivo, fotos, portada, descripción, etiquetas, precio, publicaciones con fecha) y lleva al sitio donde se arregla.
- Enseña cómo queda la portada recortada a 16:9 y 4:5 y cuánto pierde. Las fotos se ordenan con las flechas, y lo que se quita se puede deshacer.
- Calcula lo que queda por venta con la comisión, el material, las horas y otros gastos, y desde qué precio se cubren.
- **Planear** escribe una publicación por red, con su texto, su foto y su fecha. **Hacer página** crea una página local con las fotos, el precio y un formulario de encargo. **Preparar ZIP** deja las fotos numeradas, los archivos y la ficha en un paquete listo para subir.
- **Preparar una carpeta** hace de cada pieza 3D una ficha entera, con Vulcan: comprueba que se imprime, la lamina para saber gramos y horas, le hace las fotos y un vídeo girando con el mismo fondo y color en toda la serie, y escribe título, descripción, instrucciones y etiquetas en español e inglés, licencia y precio con su motivo. En una carpeta cada archivo es una pieza y cada carpeta de dentro es una pieza con sus partes. Sirve también para un lanzamiento que ya tiene su archivo y para piezas de la biblioteca de Vulcan.
- La serie (`/#serie-…`) enseña las piezas juntas con sus cifras y dice lo que no cuadra: dos con el mismo título, un precio fuera de lugar, una que no se imprime, un personaje o una marca ajena. Todo llega propuesto: se conserva entero, solo las fotos, los textos, los precios o los archivos, o pieza a pieza. Al final, un ZIP con una carpeta por pieza.
- La ficha se escribe en español e inglés y lleva licencia e instrucciones de impresión; las tres cosas van en el ZIP.
- Trae las fotos, renders y textos relacionados que encuentra en las otras apps.
- Una propuesta de cambio de otra app o del modelo se ve en **Por decidir**, dentro del lanzamiento, y se conserva o se descarta ahí.
- Los archivos soltados sobre un lanzamiento abierto se añaden; una foto se recoloca arrastrándola (o con Alt y las flechas) y Ctrl+S guarda la ficha. En los editores de publicaciones y de clientes Ctrl+S también guarda, y sobre una publicación se puede soltar una foto o un vídeo.

**Publicaciones** (`/publicacion`)
- Calendario (mes o semana), tablero, lista y métricas, filtrados por red y texto. Una publicación se arrastra a otro día o a otra columna, y se deshace.
- **Cola de publicaciones** agrupa las atrasadas, las de los próximos siete días y las que no tienen fecha.
- **Desde un medio** busca o crea el borrador de una cosa de otra app, buscándola en la memoria central o dando su referencia `hoard://`.
- Cada publicación guarda red (Instagram Reel o post, TikTok, YouTube Short o vídeo, X, Cults3D, otra), estado, fecha, título, texto, etiquetas, archivo, enlace y notas, con el límite de caracteres de su red. **Marcar publicada** apunta el enlace y la hora: el contenido se sube aparte. **Subir foto o vídeo** adjunta el archivo desde el editor.
- **Sugerir texto** pide hasta tres al modelo local. **Usar como base** copia el contenido sin fechas, enlace ni resultados. **Guardar en la memoria central** comparte su ficha con la memoria central.
- **Resultados**: lecturas a mano o por CSV (formatos de YouTube Studio, Instagram y TikTok reconocidos, columnas editables), evolución, comparación de dos momentos con la versión de la pieza que estaba en vigor, totales por red y mejores días y horas. Un dato ausente queda vacío y las monedas no se mezclan.
- **Origen**: de qué pieza sale, sus versiones, los hallazgos que llegan de otras apps y las lecturas mandadas a analizar, con su comprobación de entrega.
- **Descargar programadas (.ics)** lleva a tu agenda lo que se ve. Véase [docs/calendar-export.md](docs/calendar-export.md).

**Catálogo** (`/#catalogo`)
- Lee las carpetas de producto (`MERCATOR_PRODUCTS_DIR`) y sus `cults3d.json` sin modificarlos. Filtra por texto, sin etiquetas y sin ficha.
- Compara cada foto en portada de ordenador (16:9) y de móvil (4:5), llena o entera. Admite hasta 24 PNG, JPEG o WebP de 12 MiB y 50 megapíxeles, y señala las que no puede enseñar.
- **Traer de Vulcan** incorpora su catálogo de fichas; si la respuesta llega recortada, se vuelve a pedir carpeta a carpeta de producto y se dice cuántas faltan. **Preparar su venta** abre un lanzamiento con el producto.

**Ventas** (`/#ventas`)
- Importa el CSV de la tienda asignando fecha, producto e importe; la moneda y el pedido son opcionales (sin moneda, EUR). Entiende coma, punto y coma y tabulador, `1.234,56`, `1,234.56`, `28/09/2026`, `Sep 14, 2026`… Repetir el mismo archivo no duplica ventas.
- Ingresos por mes y por producto, por moneda y sin sumarlas entre sí. La última importación se abre con **Ver último lote**, y cualquiera desde su enlace; un lote abierto se puede retirar.

**Páginas y formularios** (`/websites`)
- Publica una carpeta o un ZIP en una dirección fija de este equipo, con servidor Python propio si lo trae. El mismo nombre corto la pone al día; se puede retirar y deshacer el último cambio sin perder sus formularios. Mercator vuelve a levantar las páginas activas al arrancar.
- Cada página tiene su buzón: pendientes, tratados o todos. **Todos los formularios** junta los de todas. **Crear o abrir oportunidad** crea la oportunidad con el mensaje, o abre la que ya tenía.
- Los agentes pueden probar un formulario con un envío sintético, deshacer la prueba y exportar la página como ZIP con su huella.
- [Formatos de paquete, formulario y destinos públicos](docs/website-publishing.md).

**Proyectos** (`/#proyectos`)
- Cuentas y altas de 30 días en Supabase, y peticiones y errores de siete días en Cloudflare, para WatchHoard y BookHoard. Se lee al arrancar, cada seis horas y con **Actualizar datos**. Cada fuente dice si está conectada y cuándo se leyó; si falla, su cifra queda vacía.

**Visitas** (`/#analitica`)
- Consulta la API Stats v2 de Plausible y guarda la consulta exacta, la respuesta, el origen y la hora: total, por día, página, procedencia o país, en periodos relativos o entre dos fechas. Compara dos consultas guardadas, las repite y las guarda en JSON. Los agentes pueden usar además filtros anidados, orden y hasta 1000 filas por página.
- Configura `PLAUSIBLE_API_KEY` en el entorno del servidor y, si procede, `PLAUSIBLE_URL` (por defecto `https://plausible.io`; los orígenes propios usan HTTPS o HTTP de bucle local). Mercator no instala scripts de seguimiento.

**Clientes** (`/#crm`)
- Oportunidades agrupadas por su siguiente paso: vencidas, hoy, próximos siete días, más adelante, sin fecha y cerradas. Se filtran por texto, etapa, proyecto, responsable y empresa, y un resumen lleva lo abierto, lo ponderado y lo ganado por moneda (estimaciones; ganado no es cobrado).
- Cada una guarda empresa, etapa, importe, probabilidad, siguiente paso, documentos y notas, y su historial de conversaciones y cambios. La fecha de una conversación se guarda aparte de la de registro.
- **Apuntar el paso como compromiso** lo crea en People con su fecha y contacto. Exporta a CSV y JSON. Un seguimiento con fecha aparece en la agenda de la familia.
- Se guardan solo los campos cambiados, así que lo que un agente toque a la vez en otros se conserva.

## Cómo arrancarlo

```sh
git clone https://github.com/Luissalet/Mercators-Hoard.git
cd Mercators-Hoard
python mercator.py   # http://127.0.0.1:5195
```

En Linux y macOS, `python3` en lugar de `python`.

Solo necesita Python 3.11 o posterior: el panel usa la biblioteca estándar. También se puede iniciar desde Hoard Hub. El servidor escucha en `127.0.0.1` y valida `Host` y comprueba `Origin` cuando está presente. Añade nombres de host admitidos con `MERCATOR_ALLOWED_HOSTS`.

Para consultar las métricas de los proyectos, copia `.env.example` a `.env`. Mercator lee las URL de Supabase de la configuración de los proyectos hermanos. Las claves de servidor pueden venir de esa configuración o de `WATCHHOARD_SUPABASE_SERVICE_ROLE_KEY` y `BOOKHOARD_SUPABASE_SERVICE_ROLE_KEY`. Para las métricas de los Workers, indica `CLOUDFLARE_ACCOUNT_ID` y un token de lectura de Analytics en `CLOUDFLARE_API_TOKEN`. Añade el prefijo `WATCHHOARD_` o `BOOKHOARD_` a estas dos variables si cada proyecto usa valores propios.

Configura `MERCATOR_PORT` y `MERCATOR_DATA_DIR` en el entorno del servidor para cambiar el puerto y la carpeta de datos. `MERCATOR_FAUSTUS_URL` sustituye la URL configurada para el copiloto.

## Conexión con Faustus y el Hub

Los relevos de producción abarcan la publicación web local, la comprobación de formularios, la exportación del ZIP de alojamiento y las fichas de publicación con entradas de calendario.

El manifiesto del plugin es `faustus-plugin.json` (contrato de la familia, `x-family`). `GET /api/health` identifica el servicio y `GET /api/agent/tools` lista las herramientas nativas. `POST /api/agent/call` acepta `{name, arguments}` y requiere el token bearer de la app, que se crea al arrancar en `data/mcp-token` por defecto.

El bloque `x-knowledge` del manifiesto dice a la memoria central de la familia qué sabe esta app: los tipos que escribe (`post`); los eventos que emite (`mercator.post.published`, `mercator.post.scheduled`, `mercator.post.drafted`, `mercator.sales.imported`); y las tablas que su catálogo puede leer (`catalog_items`, `metrics`, `post_metrics`, `posts` sin sus columnas ocultas). Ver docs/KNOWLEDGE.md del Hub.

El puente stdio `python mcp_server.py` requiere `pip install -r requirements.txt`. Reenvía las llamadas a las herramientas de Mercator al servidor HTTP local y arranca `python -m mercator` si el servidor está caído, salvo que se configure `MERCATOR_BRIDGE_AUTOSTART=0`. `MERCATOR_URL` sustituye la dirección que el puente obtiene de `MERCATOR_PORT`. El puente usa `MERCATOR_TOKEN` si se indica y, en su defecto, el fichero elegido con `MERCATOR_TOKEN_FILE` o el token de `MERCATOR_DATA_DIR`.

Herramientas por grupos:
- Lanzamientos: `launch_list`, `launch_get`, `launch_create`, `launch_update`, `launch_add`, `launch_remove_file`, `launch_order_files`, `launch_nearby`, `launch_plan_posts`, `launch_page`, `launch_package`, `launch_prepare`, `launch_series_get`, `launch_series_list`, `launch_series_keep`, `launch_series_stop`, `launch_series_resume`, `launch_series_package`.
- Catálogo y ventas: `mercator_catalog`, `mercator_catalog_preview`, `mercator_sales`, `sales_batch_get`, `catalog_from_vulcan`.
- Publicación: `posts_list`, `post_get`, `post_upsert`, `post_schedule`, `post_publish`, `post_draft_from_media`, `post_caption_suggest`, `post_metrics_add`, `post_metrics_compare`, `posts_stats`, `posts_calendar_export`.
- Webs: `website_publish`, `website_status`, `website_form_check`, `website_form_check_undo`, `website_submissions`, `website_export`, `website_export_undo`, `website_unpublish`, `website_undo`.
- Analítica: `plausible_query`, `plausible_history`.
- CRM: `crm_list`, `crm_get`, `crm_company_save`, `crm_deal_save`, `crm_patch`, `crm_activity_add`, `crm_summary`, `crm_export`.

Las respuestas grandes para agentes se pueden recortar a unos 20 000 bytes. El campo `truncated` señala el recorte. Este límite no se aplica a las API de la interfaz web. Los errores al despachar una herramienta llevan `ok: false` y un campo `error`, a veces con `code`.

Los eventos incluyen `mercator.post.scheduled`, `mercator.post.published`, `mercator.post.drafted` y `mercator.sales.imported` (incluye `batch` cuando se añaden ventas). `GET /api/family/agenda` usa el mismo token bearer e incluye las publicaciones programadas (`publish`) y los seguimientos con fecha de las oportunidades abiertas (`followup`).

**Materiales.** Los lanzamientos, las publicaciones, los productos, las webs, los envíos de formulario, los clientes, las oportunidades y los lotes de ventas se listan, se ven y se exportan para el resto de la familia (`GET /api/family/things`, `/api/family/things/preview`, `/api/family/material`). Una foto, un vídeo, un texto o un enlace de cualquier app se convierte en un borrador con su propia copia del archivo (`post_from_material`, `post_attach_media`); una tabla de ventas, en un lote que se puede deshacer (`sales_import_csv`, `sales_batch_undo`); una página se sirve en una dirección local (`website_from_material`); un contacto pasa a ser una empresa y un mensaje entra en una oportunidad (`crm_company_from_contact`, `crm_text_add`). Nada sale de este equipo.

**Propuestas.** Las publicaciones, los lanzamientos y las fichas de clientes aceptan cambios propuestos por otras apps o por el modelo (`post_upsert`, `post_schedule`, `launch_update`, `crm_patch` ensayados): se ven en su sitio y no se escribe nada hasta aceptarlos (`/api/family/proposals`). Lo que un agente escribe directamente en ellos se apunta campo a campo, y la página Cambios del Hub lo deshace sin tocar lo que hayas editado después (`/api/agent/changes`).

**Abrir por URI.** El manifiesto declara direcciones para lanzamientos, productos, publicaciones, empresas, oportunidades, webs y lotes de ventas. Cada enlace llega al registro, con foco y una acción para copiar su dirección. Los seguimientos de la agenda llevan a su oportunidad.

**Relacionado en la familia.** La ficha de una publicación programada o publicada muestra los elementos relacionados. El servidor busca en todas las esferas usando solo el título guardado. La ficha muestra el proyecto o la esfera de cada coincidencia de otras aplicaciones. Con `MERCATOR_KNOWLEDGE_BACKEND=shadow`, las lecturas de publicaciones comprueban en segundo plano si existe una ficha en la memoria central. La ficha de Mercator sigue siendo el origen y `/api/health` indica el último resultado de la comprobación.

**Enlaces de la familia.** Una referencia `hoard://` mostrada como texto se convierte en un enlace que abre el elemento en la aplicación que lo guarda: la referencia del medio de una publicación y la referencia de origen de una actividad del CRM. La etiqueta pide a la memoria central el título de esa única URI (`GET /api/family/open/describe`); la apertura pasa por el Hub. Rutas: `GET /api/family/related`, `GET /api/family/related/open`, `GET` y `POST /api/family/open`, `GET /api/family/open/describe` y los dos scripts (`/api/family/related.js`, `/api/family/uri-links.js`), todas tras la misma protección de peticiones que el resto de la API (`mercator_links.py`).

**Consultar desde Faustus.** El icono de Faustus abre el copiloto compartido en cualquier sección. Recibe la vista actual y, cuando están disponibles, los identificadores de los registros y los campos sin guardar. Al terminar un turno se actualizan las listas y las métricas guardadas y se conservan los cambios abiertos. Faustus conserva los chats, los borradores, las llamadas al modelo y las herramientas. Mercator guarda un identificador estable del copiloto en `data/copilot-space-id` por defecto. Véase [docs/copilot.md](docs/copilot.md).

**Skills.** El manifiesto solicita `catalogue-and-sales-metrics`, `measured-improvement` y `deployment-patterns` a la biblioteca de la familia. Cuando hay skills disponibles en la colección local, el puente stdio añade `skills_list`, `skill_read`, `skills_library` y `skills_assign`. Usa `HOARD_SKILLS=0` para desactivar estas herramientas del puente.

## Estructura del proyecto

| Ruta | Contenido |
|---|---|
| `mercator.py`, `mercator_family.py`, `mercator_links.py` | servidor, integración con la familia y rutas de relacionado, enlaces y apertura |
| `agent_tools.py`, `mcp_server.py` | herramientas y puente stdio |
| `crm.py`, `publishing.py`, `post_csv.py`, `calendar_export.py`, `cults_catalog.py`, `plausible_stats.py` | CRM, publicación, importación CSV, exportación de calendario, catálogo, Plausible |
| `website_publishing.py`, `website_forms.py` | alojamiento local y buzón de formularios |
| `launches.py` | lanzamientos: ficha, precio, plan, página y paquete |
| `launch_series.py`, `launch_writer.py`, `launch_rights.py` | carpetas de piezas: seguimiento y propuestas, ficha y precio escritos con las cifras medidas, personajes y marcas ajenas |
| `mercator_materials.py`, `mercator_proposals.py` | materiales y propuestas de la familia |
| `hoard_link/` | biblioteca compartida de la familia y su [licencia](hoard_link/LICENSE) |
| `static/` | interfaz: HTML, CSS y JavaScript sueltos (`index.html`, `lanzamientos.html`, `publicacion.html`, `websites.html`) |
| `docs/` | referencias de exportación de calendario, publicación web y copiloto |
| `tests/` | pruebas de Python |
| `data/` | base SQLite, token, espacio del copiloto (no versionado) |

Los datos se abren con `hoard_link.sqlkit.Database`: una conexión compartida, WAL, espera de 15 s por bloqueo y migraciones versionadas.

## Pruebas

```sh
python -m unittest discover -s tests
```

También puedes ejecutar las pruebas de Python con `python -m pytest tests` si tienes pytest. Las pruebas del puente stdio necesitan el paquete `mcp` y se omiten si no está instalado.

La herramienta de solo lectura `mercator_link_health` acepta una llamada HTTP autenticada sin argumentos. Devuelve el ID y el estado de la app sin leer proyectos web ni contactar con servicios de publicación.
