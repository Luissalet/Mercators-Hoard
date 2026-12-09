# Mercator en Faustus

Mercator sirve sus herramientas nativas en `GET /api/agent/tools` y admite llamadas mediante la API de agente o el puente MCP `python mcp_server.py`. El manifiesto `faustus-plugin.json` describe el contrato con la familia.

## Analítica web

- `plausible_query` consulta las estadísticas de una web y guarda la respuesta con su consulta, periodo, origen y fecha.
- `plausible_history` devuelve las capturas guardadas localmente. Su campo `comparison` contiene la pareja compatible más reciente dentro de la lista o `null` cuando no la hay. Se emparejan por proyecto, origen y consulta, admitiendo periodos distintos. `before_id` y `after_id` identifican las capturas. Cada fila lleva las dimensiones y los valores anteriores, posteriores y su cambio en el orden de las métricas de la consulta. Si falta un valor o la métrica no es numérica, el cambio es `null`.

La sección **Analítica web → Ver consultas guardadas** muestra la misma comparación que `GET /api/analytics/history` y MCP. La lectura del historial usa las capturas locales.
