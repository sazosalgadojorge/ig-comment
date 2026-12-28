# Publicar · Plan para gestionar contenido musical

Propuesta de producto para FlashReply · 23 de diciembre de 2026

## Avance local

Las fases 1 a 4 están implementadas para pruebas con una cuenta simulada. El servidor conserva originales privados en el volumen de datos. Se puede importar desde el navegador y preparar lotes de hasta 60 reels. Pendientes de comprobar en la cuenta real los permisos, las combinaciones de opciones y la capacidad del volumen. La fase 5 ya tiene una primera implementación en la Sala de lanzamiento. Incluye métricas por pieza, recordatorios de revisión, importes de promociones y atribución de registros con consentimiento y solicitudes desde los enlaces nuevos de DM. Falta validar el recorrido en producción.

## Resultado esperado

Preparar una semana de contenido de un lanzamiento en una sola sesión. El músico sube los originales una vez, ajusta cada pieza, asigna una plantilla de campaña, revisa el calendario y aprueba qué se publica. Más adelante puede comparar qué clips generaron interés y solicitudes de descarga.

La primera entrega se centra en Instagram. La biblioteca y los borradores deben servir también para TikTok, con opciones y validaciones propias por destino.

## Cómo se usaría

**Publicar** abre la biblioteca con un botón «Subir archivos» y una lista de borradores. Al seleccionar varios archivos, se ofrecen acciones explícitas según el material.

| Selección | Acción | Resultado |
|---|---|---|
| Un video | Crear reel | Un borrador normal o de prueba |
| Varias fotos o videos | Crear carrusel | Una publicación con orden y encuadre por elemento |
| Varios videos | Crear un reel por video | Un lote de borradores independientes |
| Material publicado | Preparar otra versión | Otro borrador que conserva el original y el vínculo con la campaña |

En escritorio, la vista previa ocupa la izquierda y los ajustes del formato la derecha. En móvil, primero se ve la pieza y debajo sus controles. La revisión final resume cuenta, audiencia, portada, texto, horario y respuestas. «Guardar borrador» queda disponible en todo el recorrido.

**Calendario** muestra cuándo sale cada pieza. **Programadas** muestra el estado, los errores y las acciones disponibles. Ambos abren la misma publicación. **Resubir reels** conserva su cola y sus reglas actuales, pero comparte las opciones del reel con Publicar.

## Orden de trabajo

### 1. Configurar un reel nuevo

- Ofrecer «Normal» o «De prueba». En el segundo caso permitir «Decido yo en Instagram» o «Instagram decide según el rendimiento». Proponer la opción manual por defecto. Un reel de prueba es una publicación real.
- Para el reel normal, mantener la opción de mostrarlo en el feed. Evitar combinaciones contradictorias de audiencia. Si Meta rechaza la prueba, dejar el error visible y nunca cambiar a normal automáticamente.
- Elegir la portada recorriendo el video o subiendo una imagen. Mostrar el encuadre aproximado del reel y de la cuadrícula. Validar que el fotograma esté dentro de la duración.
- Distinguir «Revisar sin publicar» y «Simular respuestas» de la audiencia de prueba. Mostrar en el resumen si habrá mensajes reales. Comprobar el acceso a comentarios en reels de prueba antes de ofrecer DMs automáticos para ese caso.
- Preparar el soporte de colaboradores, ubicación, etiquetas y nombre del audio original según formato y conexión. Primero probar qué combinaciones admite la cuenta.

**Comprobación**. Guardar, reabrir, programar, duplicar y reintentar sin perder los ajustes. El reel normal conserva el funcionamiento actual. Los ensayos en modo simulado no envían contenido.

### 2. Adaptar fotos y carruseles

- Elegir un marco común antes de ordenar. Ofrecer vertical 4:5, cuadrado 1:1 y horizontal 1,91:1. Para material vertical sugerir 4:5. Previsualizar la cuadrícula del perfil por separado.
- Mostrar miniaturas numeradas, ordenar arrastrando o con botones y elegir la primera lámina como portada del carrusel. Permitir «Ajustar sin cortar» con fondo o «Rellenar» con zoom y desplazamiento. Aplicar el marco al conjunto y retocar cada imagen por separado.
- Conservar el archivo original y guardar el encuadre. Generar el JPG final antes de programar y revisar sus dimensiones y peso. En videos mixtos advertir sobre recortes y mostrar el encuadre previsto. Dejar la conversión de video para una segunda entrega.
- Mostrar una vista deslizable y señalar la lámina concreta que necesita corrección. Guardar texto alternativo por imagen compatible. Si cambia la primera lámina, evitar cambiar silenciosamente los demás encuadres.

**Comprobación**. Probar un flyer vertical con texto en los bordes, una foto horizontal y un clip. Al reabrir deben conservarse orden y encuadres. Validar los casos de 2, 10, 11 y 20 elementos en interfaz, servidor y proceso de publicación antes de ampliar el máximo actual.

### 3. Biblioteca compartida y campañas

- Pasar de borradores del navegador a originales privados persistentes, con miniaturas y versiones por destino. Ofrecer importar los borradores locales sin borrarlos. Evaluar reutilizar el almacenamiento R2 empleado para las descargas.
- Separar original, versión preparada y publicación. Al cancelar una publicación, conservar el material usado por otras. Detectar archivos repetidos y permitir reanudar cargas interrumpidas.
- Agrupar por tema o lanzamiento. Una campaña guarda nombre, fecha, enlaces y plantillas para descripciones, palabras clave y respuestas. Mantener las reglas independientes de cada publicación una vez aprobada.

**Comprobación**. Subir en el computador, abrir el borrador en el celular y reutilizar un clip en dos publicaciones. Cancelar una sin afectar a la otra.

### 4. Carga por lotes y programación

Ejemplo para un remix con 12 clips. Seleccionar «Crear 12 reels», elegir una plantilla y proponer cuatro semanas de lunes, miércoles y viernes a las 19:00 de Chile. Ajustar los horarios según el calendario existente. El horario es ilustrativo.

| Ajuste de la plantilla | Posible excepción por reel |
|---|---|
| Reel de prueba con decisión manual | Reservar el anuncio oficial como reel normal |
| Texto con nombre del tema y llamada a comentar | Cambiar la primera línea de cada clip |
| Portada tomada del video | Usar la carátula del lanzamiento en una pieza |
| Palabra clave y página de descarga del tema | Desactivar las respuestas en clips de ensayo |
| Horarios disponibles del calendario | Fijar una fecha especial y respetarla al recalcular |

La tabla de revisión muestra miniatura, título, audiencia, fecha, automatización y estado. Permite «Aplicar a seleccionados», preservar excepciones, excluir archivos y «Programar N». Subir archivos solo crea borradores. Los mensajes reales requieren una decisión visible en la revisión.

**Comprobación**. Con un archivo inválido, se pueden programar solo los revisados. Un doble clic o un reinicio no duplica publicaciones. Ante una respuesta incierta de Meta se comprueba el resultado antes de reintentar. La cola consulta el cupo de la cuenta, considera las resubidas y prepara cada envío cerca de su hora.

### 5. Medir el lanzamiento

Comparar por tema y pieza las vistas, los compartidos, los guardados y los comentarios disponibles. Separar reels normales y de prueba. Proponer revisiones a las 24 y 72 horas. Para atribuir registros y solicitudes a un clip, guardar el origen en el enlace de cada publicación. Si distintas piezas usan el mismo enlace sin identificador, mostrar solo el total del tema.

## Qué revisar con Meta

La configuración local usa Graph API v23.0. Falta comprobar la versión, el tipo de conexión y los permisos activos en producción. La documentación consultada sirve para diseñar las opciones. La validación de la cuenta se hará aparte.

- La [guía de publicación de Meta](https://developers.facebook.com/documentation/instagram-platform/content-publishing) describe los carruseles de hasta 20 elementos y el encuadre según la primera imagen. La app admite 20 en cliente y servidor con pruebas en simulación. Consultar el cupo real de la cuenta para planificar los lotes.
- La [referencia de creación de medios](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media) detalla portada, fotograma, colaboradores, etiquetas, ubicación y opciones de prueba. Los contenedores de publicación caducan en 24 horas.
- El [registro de cambios de Instagram](https://developers.facebook.com/documentation/instagram-platform/changelog) documenta los reels de prueba y las restricciones para recuperar ciertos videos publicados. Conviene guardar los originales propios.
- [Meta explica los reels de prueba](https://about.fb.com/news/2024/12/trial-reels-try-content-non-followers-first-see-what-perfoms-best/). La distribución inicial prioriza a quienes no siguen la cuenta. El paso manual a seguidores se hace en Instagram.
- La [API de audio](https://developers.facebook.com/documentation/instagram-platform/content-publishing/audio-api) depende del método de conexión. Dejar para más adelante el selector de música y el editor de textos sobre video. Mantener el audio integrado en el archivo y las descripciones de publicación desde el inicio.

## Puntos de partida en el proyecto

- Editor y revisión en `web/src/Publish.jsx` y `web/src/PublishAutomation.jsx`. La biblioteca local y la vista de cuadrícula están en `web/src/Library.jsx`.
- Programación y publicaciones en `server/src/publish.js`. Unificar la configuración que se conserva al duplicar, reprogramar y reintentar.
- Reutilizar la lógica de prueba de `server/src/reposts.js` y `server/src/meta.js`. Mantener separados los límites específicos de resubidas y las reglas generales de la cola.
- Antes de publicar desde una cuenta real, ensayar con archivos ficticios y modo simulado. Las pruebas de publicación real se harán solo con contenido y destino aprobados.
