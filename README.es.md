# Mercator's Hoard

Panel local que sigue el uso de WatchHoard y BookHoard, las fichas y ventas de Cults, las publicaciones y sus métricas, el alojamiento local de webs, la analítica web y un pequeño CRM de empresas y oportunidades.

[Read in English](README.md)

## Qué es

Mercator reúne las cifras de los proyectos en un panel local. Por defecto, guarda los registros y el historial en `data/mercator.sqlite3` y consulta los servicios configurados para obtener métricas. El panel y la página de publicación están en castellano. La gestión de webs está disponible en castellano e inglés.

## Qué hace

**Proyectos activos**
- Al arrancar y cada seis horas consulta, para WatchHoard y BookHoard, el total de usuarios de Auth y las altas de los últimos 30 días en Supabase, y las peticiones y errores de los Workers durante los últimos siete días en Cloudflare. **Actualizar datos** adelanta la consulta. Cada fuente muestra su estado y la fecha de lectura cuando está disponible. Si falla una fuente, sus cifras se muestran con un guion.

**Ventas de Cults**
- Importa un CSV de ventas exportado de Cults y asigna las columnas de fecha, producto e ingreso. La moneda y el ID de venta son opcionales. Mercator usa EUR si la columna de moneda no está asignada o la celda está vacía. Si la celda contiene solo espacios en blanco, se rechaza la importación. Admite coma, punto y coma y tabulador como separadores. Reimportar el mismo fichero no duplica las ventas.
- Importes y fechas siguen las reglas de la familia (`1.234,56`, `1,234.56`, `(12.00)`, `28/09/2026`, `2026-09-28`, `Sep 14, 2026`...). El separador decimal se deduce de la columna y se reintenta por celda si falla. Las fechas requieren año.
- Los ingresos se muestran por moneda. Las monedas nunca se suman y el ingreso no se presenta como beneficio.
- **Ver lote importado** / **Ver último lote** muestran las ventas añadidas por una importación: origen, hora, filas procesadas, ventas añadidas e importes por moneda, 50 líneas por página. Consultar nunca vuelve a importar.

**Catálogo de productos**
- Lee las carpetas de producto y sus ficheros `cults3d.json` sin modificarlos. Indica `MERCATOR_PRODUCTS_DIR` en el entorno o en `.env` para elegir la carpeta del catálogo.
- Busca por título o ID local y filtra por todos, fichas sin etiquetas, o sin ficha / formato dañado, en páginas nativas de 50. Son indicadores locales de ficheros, no prueba de publicación.
- **Comparar portada** muestra una vista local de escritorio (16:9) y otra de móvil (4:5). Revisa el área que queda fuera al centrar el recorte y alterna con la foto completa. La vista respeta el orden de los nombres locales de `images` o `photos` en `cults3d.json`. Sin lista usa el orden alfabético de la carpeta. Comprueba hasta 24 PNG, JPEG o WebP de hasta 12 MiB y 50 megapíxeles cada uno, señala fotos no disponibles y conserva el enlace de producto. No publica ni reescribe la ficha.
- `catalog_from_vulcan` pide a Vulcan su catálogo de fichas y lo incorpora (requiere Vulcan en marcha).

**Publicación** (`/publicacion`)
- Los borradores recibidos de otras aplicaciones conservan el material y su revisión creativa. En **Origen y revisiones** puedes abrir ambos y seguir editando el texto en Mercator.
- Vincula las revisiones con su fecha de inicio. **Abrir métricas** lleva a la gráfica y la comparación indica qué revisión estaba vigente en cada lectura.
- **Copiar dirección de la comparación** guarda las dos fechas seleccionadas en un enlace de familia que abre la comparación directamente.
- Los hallazgos que llegan de otras aplicaciones conservan el periodo, la gráfica, la figura y la revisión exacta de las filas. Cada hallazgo tiene una dirección directa dentro de la publicación.
- **Enviar lecturas a análisis** registra las métricas y sus revisiones creativas en una tabla del proyecto y las envía a Nightingale. Envía las dos lecturas mostradas y las intermedias desde la comparación, con el editor abierto. La publicación enlaza el conjunto confirmado e indica sus fechas y el número de filas.
- **Entregas de análisis** muestra las tablas guardadas y enlaza los conjuntos confirmados. Usa **Comprobar entrega** para recuperar un resultado pendiente con su tabla original aunque hayas añadido lecturas.
- **Cola de publicaciones** reúne las programadas atrasadas, las próximas de siete días y las ideas y borradores sin programar. Muestra los recuentos y permite abrir cada ficha directamente.
- **Guardar en la memoria central** comparte la ficha de una publicación programada o publicada con título, estado, plataforma, fechas y dirección de origen. El resultado distingue el guardado del envío pendiente.
- En **Desde un medio** puedes buscar material de otras aplicaciones en la memoria central, abrir el origen y usar el resultado para crear o recuperar su publicación.
- Registra la plataforma (Instagram Reel/post, TikTok, YouTube Short/vídeo, X, Cults3D, otra), el título, el texto, los hashtags, la referencia al medio, el estado (idea, borrador, programada, publicada, archivada), las fechas, la URL y las notas. Las referencias como `hoard://lumiere/render/<id>`, `hoard://prospero/production/<id>` y `hoard://vulcan/model/<id>` se muestran como texto. Para ver una vista previa, guarda la publicación con la ruta absoluta de una imagen o un vídeo local compatible.
- Calendario semanal o mensual y tablero por estado, con contador de caracteres por plataforma y botón para copiar el texto. Programar o **Marcar publicada** actualiza el registro local. Publica el contenido por separado en la plataforma.
- **Desde un medio** crea o localiza el borrador de una referencia (si ya existe uno no archivado se devuelve sin cambios). **Usar como base** abre un borrador nuevo y editable a partir de una publicación guardada sin arrastrar fechas, URL ni métricas.
- **Descargar programadas (.ics)** exporta a tu agenda las publicaciones programadas del calendario visible y de los filtros; no sincroniza ni publica. Véase [docs/calendar-export.md](docs/calendar-export.md).
- Métricas: añade capturas a mano (visualizaciones, me gusta, comentarios, compartidos, guardados, ventas, ingresos) o importa un CSV por plataforma con asignación de columnas editable (los preajustes de YouTube Studio, Instagram y TikTok son heurísticos: revisa la asignación). Gráficas por publicación, totales por plataforma y mejores días y horas para publicar.
- **Comparar crecimiento**: compara la última captura completa en o antes de dos fechas (o de la primera a la última), con lecturas reales, cambios con signo y porcentajes. Los valores ausentes quedan vacíos, una base cero no tiene porcentaje y las monedas distintas se explican. Son cambios entre observaciones guardadas, no analítica en vivo de la plataforma ni beneficio.
- **Sugerir texto** pide hasta tres propuestas. Requiere el cliente HTTP opcional que usa la biblioteca compartida y un modelo de lenguaje que ya esté accesible.

**Webs** (`/websites`)
- En **Formularios** puedes ver pendientes o tratados, marcar un envío como tratado y volver a dejarlo pendiente. La clasificación conserva el contenido original del envío.
- **Crear o abrir oportunidad** lleva un envío a Clientes. Elige la empresa y Mercator abre la oportunidad con el contenido y la dirección del formulario. Si ese envío ya tiene una oportunidad, se abre la existente.
- Publica una carpeta o un ZIP local en una dirección fija de bucle local, con un servidor Python incluido opcional. Al publicar, **Arrancar Mercator con el Hub** solicita al Hub que habilite el arranque de Mercator. Webs muestra si Mercator arranca con el Hub o bajo demanda, o si el arranque con el Hub está en pausa o sin confirmar. Mercator recupera las webs activas al arrancar.
- Usa el mismo identificador para actualizar el paquete en su dirección actual. Puedes despublicar o deshacer el último cambio y conservar el buzón de formularios de la web.
- Los agentes pueden declarar una ruta POST para el formulario de una web estática, cotejar un envío sintético con el buzón y deshacer la prueba. También pueden exportar la revisión actual como ZIP y comprobar su huella con el SHA-256 devuelto.
- [Formatos de paquete, formulario y destinos públicos](docs/website-publishing.md).

**Analítica web**
- Al entrar en **Analítica web** se carga el historial del proyecto con la comparación más reciente. Puedes elegir otro par de capturas del mismo proyecto, sitio, origen y consulta. La comparación muestra los periodos y el cambio por dimensión. Un valor ausente se muestra como «Sin dato». La API y las herramientas `plausible_history` y `plausible_compare` consultan las mismas capturas.
- Consulta la API Stats v2 de Plausible y guarda la consulta exacta, la respuesta, el origen y la hora. La API admite periodos relativos o un intervalo explícito (**Personalizado**), métricas, dimensiones, filtros anidados, orden y hasta 1000 filas por página. Las capturas guardadas se pueden exportar a JSON o volver a consultar con su consulta completa contra el origen configurado en ese momento. Los periodos relativos se evalúan de nuevo y las fechas fijas se conservan. Configura `PLAUSIBLE_API_KEY` en el entorno del servidor y, si procede, `PLAUSIBLE_URL` (por defecto `https://plausible.io`; los orígenes personalizados usan HTTPS o HTTP de bucle local). Mercator no instala scripts de seguimiento.

**Clientes (CRM)**
- **Seguimientos** agrupa las oportunidades abiertas vencidas, de hoy, de los próximos siete días y sin fecha. Los filtros de Clientes delimitan los grupos. Pulsa una oportunidad para saltar a su fecha de seguimiento.
- **Anotar la acción guardada como compromiso** crea el compromiso en People con la fecha y el contacto si figuran en la oportunidad. Al terminar puedes abrir el compromiso desde el resultado.
- Empresas y oportunidades (etapas: lead, qualified, proposal, negotiation, won, lost, archived) de encargos de IA, desarrollo y 3D, con proyecto, responsable y referencias; filtro por proyecto, responsable, etapa y texto. **Ver sus oportunidades** limita lista, resumen y exportaciones a una empresa.
- Historial de interacciones por oportunidad: una fecha/hora ISO opcional con zona explícita se guarda como `observed_at`, aparte de la hora de registro. Anota una interacción que ocurrió; no envía nada.
- Resumen por etapa y moneda (estimaciones del responsable; ganado no es cobrado) y exportación JSON/CSV. Una oportunidad abierta con fecha de seguimiento aparece en la agenda familiar con su próxima acción o su título.
- Los formularios guardan solo los campos cambiados, así que los cambios simultáneos de un agente en otros campos se conservan.

## Cómo arrancarlo

Ejecuta `python mercator.py` desde la carpeta del proyecto y abre [http://127.0.0.1:5195](http://127.0.0.1:5195), o inicia Mercator desde Hoard Hub. El panel usa la biblioteca estándar de Python. El servidor escucha en `127.0.0.1` y valida `Host` y comprueba `Origin` cuando está presente. Añade nombres de host admitidos con `MERCATOR_ALLOWED_HOSTS`.

Para consultar las métricas de los proyectos, copia `.env.example` a `.env`. Mercator lee las URL de Supabase de la configuración de los proyectos hermanos. Las claves de servidor pueden venir de esa configuración o de `WATCHHOARD_SUPABASE_SERVICE_ROLE_KEY` y `BOOKHOARD_SUPABASE_SERVICE_ROLE_KEY`. Para las métricas de los Workers, indica `CLOUDFLARE_ACCOUNT_ID` y un token de lectura de Analytics en `CLOUDFLARE_API_TOKEN`. Añade el prefijo `WATCHHOARD_` o `BOOKHOARD_` a estas dos variables si cada proyecto usa valores propios.

Configura `MERCATOR_PORT` y `MERCATOR_DATA_DIR` en el entorno del servidor para cambiar el puerto y la carpeta de datos. `MERCATOR_FAUSTUS_URL` sustituye la URL configurada para el copiloto.

## Conexión con Faustus y el Hub

Los relevos de producción abarcan la publicación web local, la comprobación de formularios, la exportación del ZIP de alojamiento y las fichas de publicación con entradas de calendario.

El manifiesto del plugin es `faustus-plugin.json` (contrato de la familia, `x-family`). `GET /api/health` identifica el servicio y `GET /api/agent/tools` lista las herramientas nativas. `POST /api/agent/call` acepta `{name, arguments}` y requiere el token bearer de la app, que se crea al arrancar en `data/mcp-token` por defecto.

El bloque `x-knowledge` del manifiesto dice a la memoria central de la familia qué sabe esta app: los tipos que escribe (`post`); los eventos que emite (`mercator.post.published`, `mercator.post.scheduled`, `mercator.post.drafted`, `mercator.sales.imported`); y las tablas que su catálogo puede leer (`catalog_items`, `metrics`, `post_metrics`, `posts` sin sus columnas ocultas). Ver docs/KNOWLEDGE.md del Hub.

El puente stdio `python mcp_server.py` requiere `pip install -r requirements.txt`. Reenvía las llamadas a las herramientas de Mercator al servidor HTTP local y arranca `python -m mercator` si el servidor está caído, salvo que se configure `MERCATOR_BRIDGE_AUTOSTART=0`. `MERCATOR_URL` sustituye la dirección que el puente obtiene de `MERCATOR_PORT`. El puente usa `MERCATOR_TOKEN` si se indica y, en su defecto, el fichero elegido con `MERCATOR_TOKEN_FILE` o el token de `MERCATOR_DATA_DIR`.

Herramientas por grupos:
- Catálogo y ventas: `mercator_catalog`, `mercator_catalog_preview`, `mercator_sales`, `sales_batch_get`, `catalog_from_vulcan`.
- Publicación: `posts_list`, `post_get`, `post_upsert`, `post_schedule`, `post_publish`, `post_draft_from_media`, `post_caption_suggest`, `post_metrics_add`, `post_metrics_compare`, `posts_stats`, `posts_calendar_export`.
- Webs: `website_publish`, `website_status`, `website_form_check`, `website_form_check_undo`, `website_submissions`, `website_export`, `website_export_undo`, `website_unpublish`, `website_undo`.
- Analítica: `plausible_query`, `plausible_history`.
- CRM: `crm_list`, `crm_get`, `crm_company_save`, `crm_deal_save`, `crm_patch`, `crm_activity_add`, `crm_summary`, `crm_export`.

Las respuestas grandes para agentes se pueden recortar a unos 20 000 bytes. El campo `truncated` señala el recorte. Este límite no se aplica a las API de la interfaz web. Los errores al despachar una herramienta llevan `ok: false` y un campo `error`, a veces con `code`.

Los eventos incluyen `mercator.post.scheduled`, `mercator.post.published`, `mercator.post.drafted` y `mercator.sales.imported` (incluye `batch` cuando se añaden ventas). `GET /api/family/agenda` usa el mismo token bearer e incluye las publicaciones programadas (`publish`) y los seguimientos con fecha de las oportunidades abiertas (`followup`).

**Materiales.** Las publicaciones, los productos, las webs, los envíos de formulario, los clientes, las oportunidades y los lotes de ventas se listan, se ven y se exportan para el resto de la familia (`GET /api/family/things`, `/api/family/things/preview`, `/api/family/material`). Una foto, un vídeo, un texto o un enlace de cualquier app se convierte en un borrador con su propia copia del archivo (`post_from_material`, `post_attach_media`); una tabla de ventas, en un lote que se puede deshacer (`sales_import_csv`, `sales_batch_undo`); una página se sirve en una dirección local (`website_from_material`); un contacto pasa a ser una empresa y un mensaje entra en una oportunidad (`crm_company_from_contact`, `crm_text_add`). Nada sale de este equipo.

**Abrir por URI.** El manifiesto declara direcciones para publicaciones, empresas, oportunidades, webs y lotes de ventas. Cada enlace llega al registro, con foco y una acción para copiar su dirección. Los seguimientos de la agenda llevan a su oportunidad.

**Relacionado en la familia.** La ficha de lectura de una publicación programada o publicada muestra los elementos relacionados. El servidor busca en todas las esferas usando solo el título guardado. La ficha muestra el proyecto o la esfera de cada coincidencia de otras aplicaciones. Con `MERCATOR_KNOWLEDGE_BACKEND=shadow`, las lecturas de publicaciones comprueban en segundo plano si existe una ficha en la memoria central. La ficha de Mercator sigue siendo el origen y `/api/health` indica el último resultado de la comprobación.

**Enlaces de la familia.** Una referencia `hoard://` mostrada como texto se convierte en un enlace que abre el elemento en la aplicación que lo guarda: la referencia del medio de una publicación y la referencia de origen de una actividad del CRM. La etiqueta pide a la memoria central el título de esa única URI (`GET /api/family/open/describe`); la apertura pasa por el Hub. Rutas: `GET /api/family/related`, `GET /api/family/related/open`, `GET` y `POST /api/family/open`, `GET /api/family/open/describe` y los dos scripts (`/api/family/related.js`, `/api/family/uri-links.js`), todas tras la misma protección de peticiones que el resto de la API (`mercator_links.py`).

**Consultar desde Faustus.** El icono de Faustus abre el copiloto compartido en el panel, en Publicación y en Webs. En el panel y en Publicación, el copiloto recibe la vista actual y, cuando están disponibles, los identificadores de los registros y los campos sin guardar. Al terminar un turno se actualizan las listas y las métricas guardadas y se conservan los cambios abiertos. Faustus conserva los chats, los borradores, las llamadas al modelo y las herramientas. Mercator guarda un identificador estable del copiloto en `data/copilot-space-id` por defecto. Véase [docs/copilot.md](docs/copilot.md).

**Skills.** El manifiesto solicita `catalogue-and-sales-metrics`, `measured-improvement` y `deployment-patterns` a la biblioteca de la familia. Cuando hay skills disponibles en la colección local, el puente stdio añade `skills_list`, `skill_read`, `skills_library` y `skills_assign`. Usa `HOARD_SKILLS=0` para desactivar estas herramientas del puente.

## Estructura del proyecto

| Ruta | Contenido |
|---|---|
| `mercator.py`, `mercator_family.py`, `mercator_links.py` | servidor, integración con la familia y rutas de relacionado, enlaces y apertura |
| `agent_tools.py`, `mcp_server.py` | herramientas y puente stdio |
| `crm.py`, `publishing.py`, `post_csv.py`, `calendar_export.py`, `cults_catalog.py`, `plausible_stats.py` | CRM, publicación, importación CSV, exportación de calendario, catálogo, Plausible |
| `website_publishing.py`, `website_forms.py` | alojamiento local y buzón de formularios |
| `hoard_link/` | biblioteca compartida de la familia y su [licencia](hoard_link/LICENSE) |
| `static/` | interfaz web |
| `docs/` | referencias de exportación de calendario, publicación web y copiloto |
| `tests/` | pruebas de Python y JS |
| `data/` | base SQLite, token, espacio del copiloto (no versionado) |

Los datos se abren con `hoard_link.sqlkit.Database`: una conexión compartida, WAL, espera de 15 s por bloqueo y migraciones versionadas.

## Pruebas

```sh
python -m unittest discover -s tests
node --test "tests/*.test.mjs"
```

También puedes ejecutar las pruebas de Python con `python -m pytest tests` si tienes pytest. Las pruebas del puente stdio necesitan el paquete `mcp` y se omiten si no está instalado.

La herramienta de solo lectura `mercator_link_health` acepta una llamada HTTP autenticada sin argumentos. Devuelve el ID y el estado de la app sin leer proyectos web ni contactar con servicios de publicación.
