# Mercator en Faustus

## Catálogo de productos

Usa `mercator_catalog` para elegir un producto y pasa su ID a `mercator_catalog_preview` como `product_id`.
También está disponible en `GET /api/catalog/preview?id=...`. La respuesta conserva el enlace de la ficha,
sus atributos y el orden de hasta 24 fotos locales. Para cada cabecera de imagen válida, `crop_percent` indica
el porcentaje de área que pierde una portada centrada de escritorio (16:9) y otra de móvil (4:5). El navegador
comprueba la decodificación completa. El cálculo es geométrico y no identifica el motivo. Los enlaces a fotos
usan claves de la ficha. No se descargan imágenes externas ni se publica la ficha.

## Campañas y revisiones creativas

`campaign_draft_from_asset` recibe un encargo familiar v1 con `asset`, `creative`, `channel` y `caption` dentro de `payload`. Guarda el borrador y la referencia de la pieza en una transacción. `family_delivery_get` recupera el resultado por el mismo `request_id`. La interfaz y `post_campaign_get` muestran el origen y las revisiones creativas.

`post_campaign_revision_save` vincula la pieza desde `effective_at`. `post_metrics_compare` devuelve `before_creative` y `after_creative` según la fecha real de cada lectura. El localizador `metrics` de la publicación abre su gráfica. `comparison_uri` abre la comparación con las dos fechas elegidas, codificadas en UTC como segundos desde el inicio de la época Unix en `comparison:{from},{to}`.

`attach_finding` recibe un encargo v1 con `target`, `chart`, `figure`, `rows` y `period`. Devuelve la publicación con un localizador `finding:{id}` que lleva al hallazgo. La ficha conserva la revisión y el localizador de las filas.

`post_campaign_send` registra una tabla CSV en Atlas y llama a `dataset_from_revision` de Nightingale con la revisión de la tabla, su esquema y `reading_id` como clave. Usa el proyecto del borrador recibido o el indicado en la llamada. Con `readings: {first_id, last_id}` envía las lecturas entre ambos identificadores, incluidos los extremos. Cada fila conserva los valores guardados y la referencia creativa vigente. El recibo incluye fechas y número de filas. `post_campaign_check_delivery` recibe `post_id` y `request_id`. Comprueba una entrega guardada y, si falta el recibo en el destino, vuelve a enviar la misma tabla. La publicación y `post_campaign_get` conservan la referencia confirmada.

El envío desde la comparación mantiene abierto el editor de publicación y usa las lecturas guardadas que aparecen en la comparación.

Mercator sirve sus herramientas nativas en `GET /api/agent/tools` y admite llamadas mediante la API de agente o el puente MCP `python mcp_server.py`. El manifiesto `faustus-plugin.json` describe el contrato con la familia.

## Analítica web

- `plausible_query` consulta las estadísticas de una web y guarda la respuesta con su consulta, periodo, origen y fecha.
- `plausible_history` devuelve las capturas guardadas localmente. Su campo `comparison` contiene la pareja compatible más reciente dentro de la lista o `null` cuando no la hay. Se emparejan por proyecto, origen y consulta, admitiendo periodos distintos. `before_id` y `after_id` identifican las capturas. Cada fila lleva las dimensiones y los valores anteriores, posteriores y su cambio en el orden de las métricas de la consulta. Si falta un valor o la métrica no es numérica, el cambio es `null`.

La sección **Analítica web → Ver consultas guardadas** muestra la misma comparación que `GET /api/analytics/history` y MCP. La lectura del historial usa las capturas locales.

`plausible_compare` y `GET /api/analytics/compare` comparan el par seleccionado con `before_id` y `after_id`. La interfaz permite elegir el par y muestra la misma respuesta.

## Elementos de la familia

El manifiesto declara direcciones para fichas de publicaciones, webs, lotes de ventas, empresas y oportunidades. `post_get`, `sales_batch_get` y `crm_get` devuelven sus referencias. El acceso desde la agenda familiar abre la oportunidad que generó el seguimiento.

En una publicación programada o publicada, «Relacionado» consulta todas las esferas de la memoria central con el título guardado. Cada coincidencia indica su proyecto o esfera. `MERCATOR_KNOWLEDGE_BACKEND=shadow` añade una comprobación en segundo plano en `post_get` y en la ficha de lectura. El resultado se consulta en `/api/health`.

`post_share_card`, o `POST /api/posts/share-card`, escribe la ficha de una publicación programada o publicada en el servicio de conocimiento. La respuesta devuelve la referencia de Mercator y, si el servicio pide reintentar, el estado `queued`. Cada versión de la ficha usa una clave estable. Los campos enviados son título, estado, plataforma, fechas y dirección.

`post_media_sources`, o `GET /api/posts/media-sources?q=…`, busca material en el ámbito de trabajo de la memoria central. Los resultados incluyen sus direcciones de familia. `post_draft_from_media` usa esa dirección para crear o recuperar la publicación asociada.

## Materiales de otras apps

`post_from_material` prepara un borrador con `path` (foto o vídeo), `text` o `url`; `source` guarda la dirección `hoard://` del original y evita repetir el borrador. `post_attach_media` cambia la foto o el vídeo de una publicación y devuelve cómo deshacerlo. `sales_import_csv` reconoce las columnas por su nombre y devuelve el lote; `sales_batch_undo` lo retira. `website_from_material` sirve una página, una carpeta o un ZIP en este equipo. `crm_company_from_contact` crea la empresa de un contacto y `crm_text_add` guarda un mensaje en una oportunidad o abre una en una empresa. Ninguna publica ni envía nada fuera.

## Seguimientos comerciales

`crm_summary` y `GET /api/crm/summary` añaden `followups` con los vencidos, los de hoy, los próximos siete días y los que aún no tienen fecha. Cada grupo devuelve su recuento y las diez primeras oportunidades abiertas tras aplicar los filtros. `crm_patch` cambia `due_on` de una oportunidad existente.

`crm_share_followup`, o `POST /api/crm/share-followup`, registra un compromiso en People con la acción guardada, la fecha y el contacto de la oportunidad. El destino devuelve la referencia del compromiso y deduplica la misma acción de origen.

`crm_company_choices` y `GET /api/crm/companies` devuelven los nombres e identificadores que usan los selectores de empresa.

## Cola de publicaciones

`posts_queue` y `GET /api/posts/queue` devuelven los recuentos y las primeras diez fichas de cada grupo de la cola. Incluyen el estado de la programación y las direcciones de las publicaciones. Las fechas sin hora vencen al terminar ese día.

## Formularios web

`website_submissions` devuelve `source`, `reference` y `handled` para cada envío. El filtro `state` admite `pending` y `handled`. `website_submission_review`, o `POST /api/websites/submissions/review`, pone o quita el estado tratado con `slug`, `source`, `reference` y `handled`. Repetir el estado conserva el mismo resultado.

`crm_deal_from_submission`, o `POST /api/websites/submissions/deal`, crea o recupera una oportunidad a partir de `slug`, `source`, `reference` y `company_id`. La respuesta contiene la oportunidad y su referencia. El envío original tiene su propia dirección `hoard://mercator/submission/{slug}/{source}/{reference}`.

## Lanzamientos

`launch_create` empieza un lanzamiento desde un producto (`product_id`), una cosa de otra app (`source`, dirección `hoard://`) o un título. `launch_get` devuelve la ficha, las fotos y archivos, las cuentas y `checks`: lo que falta para salir. `launch_add` trae otra foto, vídeo, archivo o texto y `launch_nearby` dice qué hay relacionado en las otras apps. `launch_update` cambia título, descripción, etiquetas, precio, gastos, estado o enlace; con el modo de propuestas, el cambio se ve sobre la ficha y se acepta ahí. `launch_plan_posts` escribe una publicación por red con fecha, `launch_page` hace una página local con formulario de encargo y `launch_package` deja el ZIP listo para subir. Ninguna sube nada a internet.

`launch_prepare` prepara la venta de piezas 3D: `folder` (cada archivo es una pieza y cada carpeta de dentro, una pieza con sus partes), `ids` de la biblioteca de Vulcan o `launch_ids` que ya tienen su archivo. Vulcan comprueba, lamina, fotografía y hace el vídeo; Mercator escribe la ficha en español e inglés, etiquetas, instrucciones, licencia y precio. Vuelve al momento con la serie y sigue por detrás (minutos por pieza); `launch_series_get` dice cómo va, las cifras de cada pieza y, en `stands_out`, lo que no cuadra. Todo queda propuesto en cada lanzamiento. `launch_series_keep` conserva (`what`: all, photos, texts, price, files), solo si la persona lo pide. `launch_series_stop` para, `launch_series_resume` sigue y repite las que fallaron, `launch_series_package` hace el ZIP con una carpeta por pieza. `look` lleva fondo y colores; los valores, en `product_looks` de Vulcan. Un personaje o una marca ajena se avisa en `rights`; `launch_update` con `rights_ok` solo cuando la persona diga que lo sabe.

## Interfaz

Cuatro páginas. La portada (`/`) reúne en una sola proyectos (`/#proyectos`), clientes (`/#crm`), analítica web (`/#analitica`), ventas (`/#ventas`) y catálogo (`/#catalogo`). Lanzamientos está en `/lanzamientos` (`/#lanzamientos`, `/#lanzamiento-N` y `/#serie-ID` llevan allí), publicaciones en `/publicacion` (una ficha, `/publicacion#post-N`) y webs con sus formularios en `/websites` (`/websites?site=…`).
