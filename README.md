# FlashReply

by [@doblesmusic](https://www.instagram.com/doblesmusic/)

App local para enviar **una respuesta privada (DM) con un enlace** a quienes comentaron un reel o post de Instagram, sin hacerlo a mano.

- `server/`: Node + Express. Guarda el token en `.env` y es el único que habla con Meta. Escucha solo en `127.0.0.1`.
- `web/`: React + Vite. Elegir la publicación, revisar comentarios, escribir el mensaje y enviar con progreso.

## Trabajo diario

- El botón **+** abre las acciones rápidas desde cualquier vista. Puedes crear una publicación, un lanzamiento, un evento, un cobro, un contacto, un sello o una página de descarga, o configurar respuestas.
- Usa **⌘ K** o **Ctrl K** para encontrar secciones, contactos, sellos, eventos, publicaciones y descargas. El buscador guarda las seis últimas búsquedas en este navegador. Elige **Borrar historial** para quitarlas. Al final de los resultados puedes consultar más publicaciones de Instagram.
- **Mi día** usa la zona del calendario. La campana se actualiza dentro de la aplicación cada minuto y al volver a la ventana. Al abrirla se marcan como leídos los avisos presentes. Muestra hasta 20 avisos y prioriza los pendientes vigentes, incluidos seguimientos vencidos. Los avisos históricos dejan de aparecer tras 30 días. No se envían correos ni notificaciones externas.
- Arrastra una cita individual a otro día en la cuadrícula. Las series se editan completas. Una serie mensual omite los meses sin ese día. Las publicaciones se mueven desde **Programadas**. Duplicar una de Instagram crea una copia sin activar respuestas. Para TikTok hay que confirmar la privacidad en un nuevo envío.
- **Vista** permite elegir columnas y orden. En Networking y Fans también puedes guardar filtros con nombre. Las preferencias, lecturas y plantillas se guardan en el navegador. Los borradores nuevos, originales y campañas se guardan en la cuenta. Los borradores anteriores siguen en IndexedDB en el navegador de origen hasta que los elimines.
- Los contactos, las conversaciones y el calendario se guardan en el servidor. Las estadísticas diarias de las páginas de descarga se registran en UTC a partir de la actualización, hasta 366 días con actividad. El total histórico se conserva.

## Cómo está ordenada la app

En el computador, el menú lateral tiene ocho entradas. Al elegir una, las pestañas de arriba muestran las vistas relacionadas. Con **⌘ B** o **Ctrl B** puedes reducir la barra a íconos. El perfil está al pie del menú y da acceso a Ajustes.

En el celular, la barra inferior contiene **Inicio**, **Agenda**, **+**, **Contenido** y **Más**. Pulsa **+** para abrir las acciones rápidas o **Más** para ir a las demás secciones y a **Perfil y ajustes**.

| Sección | Qué encuentras |
| --- | --- |
| Inicio | Mi día, próximas publicaciones, actividad, automatizaciones y resumen de Instagram. |
| Contenido | Publicar, borradores, publicaciones programadas e historial. |
| Lanzamientos | Sala de lanzamiento y páginas de descarga. |
| Agenda | Calendario y cobros. |
| Contactos | Networking, sellos discográficos y fans. |
| Automatizaciones | Comentarios y DMs, respuestas a historias y resubidas de reels. |
| Anuncios | Mis anuncios y Promocionar. |
| Estadísticas | Tu cuenta, publicaciones, métricas de historias y comparación de cuentas. |

Cada pantalla conserva su dirección, por ejemplo `/publicar`. Los marcadores anteriores, como `/#/crear/publicar`, siguen funcionando.

### Interfaz: Tailwind y shadcn/ui

La web usa [Tailwind CSS](https://tailwindcss.com) v4 y [shadcn/ui](https://ui.shadcn.com). Los componentes base están en `web/src/components/ui/` (licencia MIT). Los temas claro y oscuro y los estilos compartidos están en `web/src/index.css`.

En Comentarios y DMs e Historias, la vista previa permite recorrer variantes sin enviar mensajes. Las opciones de frecuencia y filtros se abren desde el resumen de la regla. El menú «···» de cada reel reúne las acciones secundarias, como detener el automático u olvidar la configuración.

- Listas en tablas (`Table`), formularios con `Input`, `Textarea`, `Checkbox`, `RadioGroup`, `Switch` y `Select`, avisos con `Alert`, estados con `Badge`, carga con `Spinner`, `Skeleton` y `Progress`, vacíos con `Empty` y gráficos con `Chart` (recharts, cargado aparte al abrir Tu cuenta).
- Todo lo que envía, publica o borra de verdad pide confirmación con `AlertDialog`, mediante `useConfirm` de `components/confirm.jsx`. `components/notice.jsx` junta los avisos de error, de información y de carga.
- `Button` y los overlays de `AlertDialog` y `Sheet` usan `forwardRef`, porque la app usa React 18 y Radix necesita la ref (shadcn/ui está pensado para React 19).
- Para sumar un componente: copia su archivo del estilo `new-york-v4` a `components/ui/` (o usa `npx shadcn add`, con `components.json`).

## Reglas de Meta que condicionan todo

Según la documentación de Meta (Private Replies):

- Solo se puede enviar **un mensaje por comentario**.
- El mensaje debe enviarse **dentro de 7 días** desde que se creó el comentario. La app marca los más antiguos y no los envía.
- Después de ese mensaje solo puedes escribir más si la persona responde (ventana de 24 h). Por eso **el enlace va en el primer mensaje**.
- Los comentarios con solo GIF o sticker llegan **sin el campo `text`**, y la API no tiene ningún campo que diga si es GIF o sticker (`media_type` no existe en comentarios; los campos desconocidos se ignoran sin error). La app los marca como "GIF/sticker" por esa ausencia.

## Estilo ManyChat

- **Variantes**: varias versiones del DM; a cada persona le llega una al azar.
- **Botón**: el DM puede salir como plantilla con un botón que abre el enlace (título de hasta 20 caracteres, URL `https://`). Meta no documenta botones en respuestas privadas, así que si rechaza la plantilla (HTTP 400) se manda el mismo texto con el enlace al final; el registro guarda `format` (`button`, `text` o `text-fallback`). En Instagram web los botones no se ven, solo en la app.
- **Respuesta pública**: después del DM, responde debajo del comentario (también con variantes). Solo se publica si el DM salió bien. Requiere el permiso de gestionar comentarios (`instagram_manage_comments` / `instagram_business_manage_comments`).
- **Solo responder el comentario**: modo por reel que publica solo la respuesta pública, sin DM (a mano o con el automático). No tiene el límite de 7 días de los DMs y cada comentario se responde una vez; no cuenta como DM enviado, así que si después usas el modo DM a esa persona le llega igual.
- **Palabra clave**: filtra comentarios que contengan alguna palabra (sin importar mayúsculas ni tildes). Los GIF/sticker se incluyen o excluyen con un interruptor.
- **Automático** revisa la publicación cada 1–10 min y responde solo a comentarios nuevos desde que se activó. Puedes pasar de prueba a envío real con confirmación. Se conserva la regla probada y se reinician los contadores. Para editarla, detén el automático.
- **Enviar ahora** carga los comentarios existentes al abrir la pestaña. Puedes elegir destinatarios, simular o enviar una sola vez. Los cambios de mensaje y filtro se guardan en el borrador del reel y no modifican un automático en curso.
- **«Ya se lo mandé»**: si le mandaste el enlace a alguien por fuera de la app, márcalo en su comentario y deja de ser enviable (él y sus otros comentarios); «Desmarcar» lo revierte. Solo afecta entradas `manual`, nunca envíos reales. La app no lee tu bandeja de DMs: Meta limita mucho esas consultas.
- Si Meta responde que el comentario **ya tiene respuesta privada** (p. ej. se la diste desde Instagram), se registra como hecho en vez de fallo.
- Antes de cada envío real se vuelve a leer el registro y se reserva el comentario y el usuario, para que un envío manual y uno automático simultáneos no le escriban dos veces a la misma persona.

## Resubir como reel de prueba

Automatizaciones › Resubir reels. Vuelve a subir un reel tuyo como **reel de prueba** (`trial_params` de la API de publicación): Instagram lo muestra primero solo a quienes **no te siguen**, así tus seguidores no ven contenido repetido.

- **¿Cuándo lo ven tus seguidores?** `MANUAL` (por defecto): lo decides tú en la app de Instagram. `SS_PERFORMANCE`: Instagram lo comparte solo si rinde bien. Meta no ofrece por API pasar un reel de prueba a seguidores.
- **Reglas para no perjudicar la cuenta** (las aplica el servidor; se cambian con variables `REPOST_*`, ver `.env.example`):
  - máximo 3 resubidas cada 24 h y al menos 4 h entre una y otra;
  - solo reels con más de 7 días;
  - el mismo reel, como mucho 3 veces y cada 14 días;
  - la descripción tiene que ser distinta a la original y a las resubidas anteriores (sin contar mayúsculas, tildes ni espacios); hasta 30 hashtags;
  - no se puede resubir una resubida; las resubidas fallidas no cuentan.
- **Portada**: puedes elegir otro segundo del video (`thumb_offset`) para que no se vea igual.
- **Modo prueba**: revisa las reglas y el cupo de Meta (`content_publishing_limit`, 100 publicaciones por API cada 24 h) sin publicar nada.
- **Métricas**: por cada reel resubido muestra vistas, alcance, me gusta, comentarios, compartidos y guardados del original y de cada resubida, y cuánto sumaron las resubidas. Si Meta rechaza alguna métrica (cambian seguido), se piden de a una y se muestran las que existan.
- **Video**: Meta lo descarga desde el `media_url` del reel. Si no puede y está `PUBLIC_URL`, el servidor lo descarga y lo ofrece un momento en `/repost-video/<nombre aleatorio>.mp4`, y después lo borra. Los reels con música con derechos pueden venir sin `media_url`: esos hay que resubirlos desde la app.
- Requiere el permiso de publicar contenido: `instagram_business_content_publish` (o `instagram_content_publish` con token `EAA`). Sin él Meta responde con error de permisos y la app lo dice.
- El registro queda en `data/reposts.json`.

### Resubida automática diaria

En la misma pantalla. Armas una **cola** de reels y una lista de **ganchos** (primeras líneas). Una vez al día, a la hora elegida (zona `REPOST_TZ`, por defecto `America/Santiago`), el servidor toma el primer reel de la cola que las reglas de arriba permitan y lo resube como reel de prueba con «gancho + descripción original», usando un gancho que ese reel no haya usado. Al publicarse pasa al final de la cola.

- Empieza en **Modo prueba**: revisa y muestra qué habría publicado, sin publicar. «Probar ahora» hace la misma revisión en el momento (en Modo prueba no cuenta como la del día).
- Si el cupo de 24 h o las 4 h entre resubidas no dejan, espera y reintenta ese mismo día; si Meta falla, reintenta cada hora (hasta 3 veces). Los reels que no se pueden (menos de 7 días, recién resubidos, sin ganchos nuevos, sin video) se saltan y se muestra por qué.
- Queda en `data/repost-schedule.json` y sigue activa después de reiniciar el servidor (hasta que la apagues).

## Descargas y fans

Lanzamientos › Descargas (y Contactos › Fans). Reemplaza a Hypeddit con páginas propias para regalar remixes.

- **Página de descarga** (`/<código>`, pública, sin contraseña). La carátula, el título y el reproductor de SoundCloud se mantienen visibles durante el recorrido. Cada página muestra solo los pasos que el artista activó. El fan puede dejar sus datos, abrir SoundCloud y luego descargar el archivo. Sin JavaScript se muestra todo en una sola vista.
- **Apoyo en SoundCloud**. Comentar, dar like, repostear y seguir son opcionales. «Abierto» indica que el fan tocó el enlace. FlashReply no comprueba qué hizo después en SoundCloud.
- **Conectar con SoundCloud** (con `SOUNDCLOUD_CLIENT_ID` y `SOUNDCLOUD_CLIENT_SECRET`, como Droploud). El fan marca qué hacer (y escribe su comentario), autoriza la app en SoundCloud (OAuth 2.1 con PKCE) y FlashReply da like, repostea, sigue y comenta con su cuenta. El token se usa una sola vez: después se cierra su sesión y no se guarda. Si una acción falla, las demás siguen y la página dice cuál no resultó. Lo hecho se cuenta aparte como verificado. Si el fan dejó su correo con aceptación, al volver se agrega su usuario de SoundCloud (de `/me`) a su ficha en Fans; la página lo avisa junto al botón.
- **Exigir SoundCloud para descargar** (opcional, por página). La descarga se desbloquea solo después de conectar la cuenta, y se hacen todos los pasos activos. El servidor lo exige con un permiso firmado de una hora (con `SESSION_SECRET`, o una clave que cambia al reiniciar). Sin credenciales de SoundCloud no se exige nada.
- **Configurar la app de SoundCloud**: créala en https://soundcloud.com/you/apps y pon como «Redirect URI» `https://<GATE_PUBLIC_URL>/soundcloud/callback` (o la de `SOUNDCLOUD_REDIRECT_URI`; tiene que coincidir exacto). Con `MOCK_META=1` y sin credenciales, la conexión se simula sin salir de la página.
- **Desde el DM**. Activa el botón y selecciona una página de descarga. El enlace nuevo usa `…/<código>?ref={mediaId}`. FlashReply sustituye la variable por el identificador de la publicación. Los botones anteriores con `?ig={username}` siguen funcionando sin atribución. Para comenzar a medir, vuelve a elegir la página y guarda la automatización.
- **Archivo en tu servidor** (opcional, recomendado). En vez de un enlace de Drive o Dropbox, sube el WAV, MP3, AIFF, FLAC, M4A, OGG o ZIP desde el panel (máximo `GATE_MAX_FILE_MB`, 500 MB por defecto). El formato se comprueba por los bytes del archivo. Queda en `data/gate-files/` (en Railway, dentro del volumen de `DATA_DIR`: revisa que tenga espacio) y se descarga desde `/<código>/file` con un permiso firmado que vale una hora y que solo entrega la página, así no se puede compartir el archivo directo. Se descarga con su nombre original. Al cambiar el archivo o borrar la página se borra el anterior, y lo subido sin usar se borra al día siguiente.
- **Archivos en Cloudflare R2** (recomendado si el volumen se queda corto). Con `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` y `R2_BUCKET`, los archivos nuevos van a R2: el navegador sube directo con un enlace prefirmado y el fan descarga directo de R2 (enlace de 15 min que solo entrega la página tras el permiso de una hora). No usan el disco ni el tráfico de Railway, y R2 no cobra por descargas. Los archivos ya subidos al disco siguen funcionando. Para configurarlo:
  1. En Cloudflare › R2, crea un bucket (privado, sin dominio público).
  2. R2 › «Manage API tokens» › crea un token con «Object Read & Write» solo para ese bucket. Copia el Access Key ID, el Secret Access Key y el Account ID.
  3. En el bucket › Settings › CORS policy, permite subir desde la app (pon tus dominios):
     ```json
     [{ "AllowedOrigins": ["https://server-production-d7a9ba2a.up.railway.app", "http://localhost:5180"], "AllowedMethods": ["PUT"], "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
     ```
  4. Agrega las cuatro variables en Railway. El formulario dirá «Se guarda en Cloudflare R2».
- **Correo para descargar**: si la página lo pide (opción por página), el fan tiene que escribir su correo y marcar la casilla de aceptación para continuar; «Continuar» se activa recién entonces y el servidor también lo exige (se guarda el texto aceptado y la fecha). Sin esa opción, se descarga sin dejar datos. Máximo 10 registros por IP cada 10 min (la descarga sigue igual).
- **Etapas en Fans**. Al aceptar y continuar se guarda el registro. Sin JavaScript se guarda al enviar el formulario. Una autorización correcta marca «Conectado», incluso si SoundCloud no devuelve el nombre. Una cancelación o fallo de autorización marca «Error de conexión». Si la persona cierra la ventana sin volver, queda «Registrado». El primer acceso autorizado a la descarga por intento marca «Descarga solicitada». La app no puede verificar si la transferencia terminó.
- **Conversión en Fans**. Porcentaje de contactos con al menos una solicitud entre los registrados con seguimiento, para todos los temas o para el tema seleccionado. Se conservan los últimos 50 intentos por contacto. Los registros anteriores se muestran aparte y quedan fuera del cálculo. El CSV separa los temas solicitados de los registrados.
- **Números por página**: visitas, toques en comentar, like, repost y seguir, descargas y cuántos dejaron datos. Las visitas, los clics y las solicitudes se cuentan una vez por IP cada 30 min. Las IP solo se usan en memoria. Son toques en los botones: SoundCloud no informa si la persona terminó comentando.
- **Fans**: una fila por persona, uniendo a quienes dejaron datos con quienes comentaron tus reels y recibieron DM o respuesta desde FlashReply (sale del registro de envíos). Buscar, filtrar, exportar CSV y borrar los datos de alguien que lo pida. La app no lee tu bandeja de DMs, así que quien solo te escribió por mensaje no aparece. FlashReply no envía correos: la lista es para que la uses donde quieras.
- «Traer título y carátula» usa el oEmbed público de SoundCloud (sin credenciales). En `MOCK_META=1` devuelve datos de ejemplo.
- Queda en `data/gates.json` y `data/fans.json` (en Railway, dentro del volumen de `DATA_DIR`). Los enlaces usan un código estable de 12 caracteres que se conserva al editar el título. Las direcciones anteriores con `/d/<nombre>` siguen funcionando y comparten estadísticas. Para elegir el dominio de descarga, configura `GATE_PUBLIC_URL` con el origen HTTPS. Si está vacío, se usa `PUBLIC_URL` o el origen de la petición.
## Métricas de la cuenta

Estadísticas › **Tu cuenta** (solo lee, nada se publica). Para los últimos 7, 14 o 28 días muestra:

- **Alcance y vistas de quienes no te siguen**: qué parte de tu alcance (`reach`, desglose `follow_type`) y de tus vistas (`views`, desglose `follow_type`) viene de cuentas que no te siguen.
- **Seguidores en el período**: cuántos te siguieron y cuántos dejaron de seguirte (`follows_and_unfollows`).
- **Seguidores nuevos por día** (`follower_count`): Meta da como mucho los últimos 30 días, sin el día de hoy.
- **Mejor hora para publicar** (`online_followers`): seguidores conectados por hora, en la hora de quien mira la pantalla, con las 3 mejores marcadas.
- **De dónde son tus seguidores** (`follower_demographics` por país, edad y género): % de España y de Europa entre los 45 países principales que entrega Meta.

`follower_count` y `online_followers` solo existen para cuentas con 100 seguidores o más. Cada bloque se pide por separado: si Meta rechaza uno, los demás se muestran igual y la pantalla dice cuál faltó. Se guarda 10 minutos en memoria; «Actualizar» vuelve a pedirlo.

Requiere el permiso de métricas: `instagram_business_manage_insights` (token `IGAA`) o `instagram_manage_insights` + `pages_read_engagement` (token `EAA`). Si Meta responde `#10` en algún bloque, la pestaña revisa el token (permisos concedidos, app con la que se generó y tareas en la página de Facebook conectada) y muestra la causa más probable. Sin él, la pestaña explica cómo agregarlo.

## Comparar cuentas

Estadísticas › **Comparar cuentas**: tus números públicos al lado de otras cuentas que agregues por usuario (otros DJs o productores).

- **Qué muestra:** seguidores, publicaciones en los últimos 30 días, y vistas (reels), me gusta y comentarios promedio de sus últimas 25 publicaciones, más la interacción ((me gusta + comentarios) ÷ seguidores). Se puede ordenar por cualquier columna.
- **Historial:** cada vez que se abre la pestaña se guarda una foto del día de cada cuenta en `data/compare.json` (una por día, hasta un año). De ahí salen las columnas «7 días» y «30 días» (cambio de seguidores) y la tendencia, así que se llenan con el uso.
- **Qué no muestra:** alcance, audiencia, de dónde son los seguidores ni nada privado de otras cuentas. Meta no lo entrega.
- **Límites de Meta:** solo cuentas profesionales (Business o Creator); las personales y las con restricción de edad no aparecen. Si una cuenta oculta los me gusta, su interacción queda en blanco. Cada cuenta se consulta como máximo cada 30 minutos («Actualizar números» lo fuerza), porque estas consultas cuentan contra el límite por hora de tu cuenta. Hasta 20 cuentas.

### Token para comparar (Business Discovery)

Usa [Business Discovery](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery), que Meta solo ofrece en la API con **inicio de sesión de Facebook**: necesita un token que empiece con `EAA` y el ID de tu cuenta de Instagram. Con un token `IGAA` (Instagram Login) la pestaña lo avisa y deja armar la lista igual.

Para no tocar el token del resto de la app, ponlo aparte en `COMPARE_ACCESS_TOKEN` y `COMPARE_IG_USER_ID`. Si no están, se usan `IG_ACCESS_TOKEN` e `IG_USER_ID`.

1. Tu Instagram tiene que ser profesional y estar **vinculado a una página de Facebook** que administres (Instagram → Configuración → Centro de cuentas, o en la página de Facebook → Configuración → Cuentas vinculadas).
2. En [Meta for Developers](https://developers.facebook.com/), en tu app, agrega el producto o caso de uso de **Instagram con inicio de sesión de Facebook** (Facebook Login for Business).
3. Abre el [Explorador de la API Graph](https://developers.facebook.com/tools/explorer/), elige tu app y en «Permisos» marca `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement` y `pages_show_list`. Si tu rol en la página viene de un Business Manager, agrega también `ads_read`. Toca **Generate Access Token** y acepta con el usuario de Facebook que administra la página.
4. Ese token dura alrededor de una hora. Pégalo en el [Depurador de tokens](https://developers.facebook.com/tools/debug/accesstoken/) y toca **Extend Access Token** para uno de unos 60 días (o crea un token de usuario del sistema en el Business Manager, que no vence).
5. Saca el ID de Instagram en el Explorador: `GET me/accounts` (da el id de tu página) y luego `GET {id-de-la-página}?fields=instagram_business_account`. El número de `instagram_business_account.id` es el ID.
6. En Railway → Variables pon `COMPARE_ACCESS_TOKEN` (el `EAA…` largo) y `COMPARE_IG_USER_ID` (el ID). Railway redespliega solo.

Mientras la app de Meta esté en modo desarrollo, esto funciona para las personas con rol en la app (tú como administrador). Cuando el token de 60 días venza, repite los pasos 3 y 4.

## Historias

Automatizaciones › Historias (respuestas) y Estadísticas › Publicaciones (métricas). Dos partes, las dos apagadas hasta que las enciendas:

### Respuesta automática por DM

Le manda un DM a quien **te menciona en su historia** o **responde una historia tuya**. Cada tipo se enciende por separado, con variantes de mensaje (`{username}` se cambia por su usuario) y, para las respuestas, una palabra clave opcional.

- Empieza en **Modo prueba**: registra qué habría enviado, sin enviar.
- Meta solo deja escribirle a esa persona **dentro de las 24 h** siguientes; los avisos más viejos se saltan.
- **Un DM por persona**: un aviso repetido de Meta se procesa una vez, y a la misma persona no se le vuelve a escribir hasta que pasen los días elegidos (1 a 30, por defecto 7), aunque te mencione otra vez.
- Máximo `STORY_MAX_PER_HOUR` DMs por hora (por defecto 30) y la misma pausa entre mensajes que el resto (`SEND_DELAY_MS`). Si Meta limita, espera 15 min y reintenta mientras siga dentro de las 24 h.
- La lista «Últimos avisos» muestra cada mención o respuesta que llegó y qué se hizo (enviado, en prueba, sin enviar y por qué, fallido).
- Queda en `data/story-replies.json`. Los avisos que estaban en cola al reiniciar se retoman.

Funciona con **avisos de Meta (webhook)**, no revisando la bandeja. Para activarlo:

1. Variables en Railway: `PUBLIC_URL` (ya la tienes si resubes reels), `IG_WEBHOOK_VERIFY_TOKEN` (una cadena que inventas) y `IG_APP_SECRET` (en tu app de Meta: **Instagram → Configuración de la API con inicio de sesión de Instagram → Secreto de la app de Instagram**; si la firma no calza, prueba con el secreto de **Configuración → Básica** en `META_APP_SECRET`).
2. En tu app de Meta: **Instagram → Webhooks** (o *Webhooks → Instagram*): URL de devolución `https://<tu-servicio>.up.railway.app/webhooks/instagram`, el mismo token de verificación, y suscribe el campo **`messages`**.
3. La app de Meta tiene que estar en modo **Live** para que Meta mande avisos.
4. Token `IGAA`: botón «Activar avisos en mi cuenta» en Ajustes (llama a `POST /me/subscribed_apps?subscribed_fields=messages`). Token `EAA`: se activa suscribiendo la página de Facebook conectada a la app.
5. En la app de Instagram activa **«Permitir acceso a los mensajes»** (en los controles de mensajes, *Herramientas conectadas*; el lugar exacto cambia según la versión). Sin eso Meta no entrega los mensajes a la API.

Permisos: los de mensajes que ya usas (`instagram_business_manage_messages`, o `instagram_manage_messages` con `EAA`). Las menciones solo llegan si la cuenta que te menciona es pública o te sigue.

### Métricas de historias

Meta entrega las métricas de una historia **solo mientras está activa (24 h)**. Con «Guardar métricas cada hora» encendido, el servidor pide tus historias activas cada hora y guarda: alcance, vistas, respuestas, compartidas, visitas al perfil, seguidores, y cuántos **salieron**, pasaron a la **siguiente** o **volvieron** (con el % sobre el alcance). Así quedan después de que la historia vence. Con menos de 5 vistas Meta no muestra métricas. Queda en `data/story-insights.json`.

Requiere el permiso de métricas: `instagram_business_manage_insights` (o `instagram_manage_insights` + `pages_read_engagement` con `EAA`).

## Uso rápido (sin token, datos simulados)

```bash
npm install
npm run dev:mock
```

Abre http://localhost:5180. Nada se envía ni se llama a Meta.

## Uso real

1. Necesitas una cuenta de Instagram **profesional** y una app en [Meta for Developers](https://developers.facebook.com/) con el producto *Instagram API con Instagram Login*.
2. Genera un token de acceso con los permisos de comentarios y mensajes (`instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`), más `instagram_business_manage_insights` si quieres ver las métricas de la cuenta. Verifica los nombres exactos en la documentación de Meta, pueden cambiar.
3. Copia `.env.example` a `.env` y pon el token en `IG_ACCESS_TOKEN`.
   - Si el token empieza con `EAA` (Facebook / usuario del sistema, caso de apps con login unificado), pon también `IG_USER_ID` con el ID de la cuenta de Instagram. Se obtiene con `GET https://graph.facebook.com/v23.0/me/assigned_instagram_accounts`. Permisos: `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages` (y `instagram_manage_insights` + `pages_read_engagement` para las métricas de la cuenta).
   - Si empieza con `IGAA`, deja `IG_USER_ID` vacío.
   - El panel «Instagram API setup with Unified login» (caso de uso de Instagram) entrega un token `EAA`: va con `IG_USER_ID` y usa los permisos `instagram_*` de Facebook (para las métricas, `instagram_manage_insights`, no `instagram_business_manage_insights`). Al arrancar, el registro dice si el token funciona y qué permiso le falta.
   - Si el token empieza con `IGAA`, la app ignora `IG_USER_ID` aunque esté puesto.
4. `npm install && npm run dev` y abre http://localhost:5180.

El token **nunca** se envía al navegador ni se sube a git (`.env` está en `.gitignore`).

## Seguridad y buenas prácticas

- Empieza siempre con **Modo prueba** y luego con **Enviar solo 1**.
- Hay una pausa entre mensajes (`SEND_DELAY_MS`, mínimo 2 s) y el envío se detiene si Meta responde con límite de uso o token inválido.
- `data/sent.json` registra los envíos reales para no repetir comentario ni usuario. Está fuera de git.
- `data/settings.json` guarda lo que escribes en la página (mensajes, botón, filtro, intervalo y la última publicación), así no hay que rellenar todo al reiniciar. El Modo prueba siempre empieza activado y el envío automático no se reactiva solo.
- Envía solo a personas que comentaron pidiendo el enlace. Meta pide opt-in para escribir por mensajes.

## Networking

En **Contactos › Networking** (`/networking`), usa **Nuevo contacto** para registrar a un productor, DJ, artista o sello. Solo necesitas un nombre o alias. La ficha permite indicar rol, géneros, empresa, país, ciudad, Instagram, correo, teléfono, enlace musical, estado, fechas y notas. Pulsa el nombre o el lápiz para editarla. El usuario de Instagram no se puede repetir.

El directorio se ordena por próximo seguimiento y luego por nombre. Busca por texto, filtra por rol o estado y usa **Pendientes** para ver a quién escribir. **Exportar CSV** descarga los contactos filtrados. Los seguimientos aparecen en el calendario como eventos de día completo que abren la ficha. Al cambiar o quitar la fecha, el calendario se actualiza al volver a abrirlo. No se envían mensajes.

Elige un país y busca tu ciudad. Puedes escribir sin tildes y usar una localidad que falte en la lista. Cambiar de país limpia la ciudad anterior.

Las fichas se guardan en el servidor en `DATA_DIR/contacts.json` (en simulación, `contacts.mock.json`), separadas de Fans. Las rutas `/api/contacts` y `/api/contacts/:id` usan la sesión de la app.

Las localidades provienen de [GeoNames](https://www.geonames.org/) vía [cities.json](https://github.com/lutangar/cities.json), con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Al iniciar Vite o compilar, `web/scripts/cities.js` agrupa los nombres por país, elimina duplicados y los ordena. Solo se descarga el listado del país elegido.

## Sellos discográficos

En **Contactos › Sellos** (`/sellos`) puedes registrar un sello por nombre, añadir su contacto de A&R, indicar si acepta demos y anotar los requisitos y el portal de envío. El botón del portal abre la página del sello. FlashReply no envía música automáticamente.

El directorio comparte las fichas con Networking. Los contactos con rol **Sello** aparecen en ambas vistas. Si cambias el rol en Networking, la ficha sale del directorio. Si la eliminas, también se elimina de Networking y del calendario. Puedes filtrar por recepción de demos, favoritos y pendientes, buscar por género o ubicación y exportar los resultados en CSV.

## Calendario del artista

En **Agenda › Calendario** (`/calendario`), elige un día y pulsa **Nuevo evento**. Puedes organizar lanzamientos, shows, sesiones de estudio, entregas, promociones y reuniones. La vista Mes muestra el detalle del día seleccionado. Agenda lista los eventos del mes y permite filtrarlos por tipo. Abre un evento para editarlo o eliminarlo. Las publicaciones pendientes de Instagram y TikTok aparecen automáticamente y se gestionan en Programadas.

**Cobro**. En el editor de un evento activa **Cobro** para anotar el monto, la moneda (CLP, USD o EUR) y quién paga. **Quién paga** sugiere tus contactos de Networking: al elegir uno, el cobro queda vinculado y aparece en su ficha. También puedes escribir un nombre libre. En **Abonos** registra anticipos y pagos parciales con su fecha y una nota, o usa **Pagado completo hoy**. En **Gastos** anota transporte, equipo o comisiones para ver la ganancia del show. Al día siguiente de terminar el evento, si falta dinero, la campana pregunta si ya te pagaron. **Sí, pagado** registra el saldo con la fecha de hoy. **Aún no** vuelve a preguntar en 3 días. El calendario también muestra el total pendiente. Los eventos que se repiten no llevan cobro: crea una fecha por cada cobro. Los montos no se incluyen en el enlace de **Sincronizar**.

**Cobros** (`/cobros`, en Agenda) reúne los eventos con cobro. Arriba muestra lo que falta cobrar de cualquier año, lo cobrado en el año elegido y lo que viene en las próximas fechas. El resumen por mes cuenta cada cobro en el mes del evento: el gráfico separa lo cobrado, lo pendiente y lo próximo en la moneda más usada del año, y la tabla incluye todas las monedas. Lo abonado cuenta como cobrado y el saldo como pendiente. La tabla suma también los gastos y la ganancia de cada mes. **Por quién paga** muestra lo cobrado y lo que debe cada productora, local o persona; al elegir una fila se filtra la lista. La lista se filtra por estado y se busca por evento o por quién paga. **Marcar pagado** o **Pagar saldo** registra lo que falta con la fecha de hoy. **Nuevo cobro** abre el editor del calendario con el cobro activado.

La agenda usa la misma zona horaria que las publicaciones (`REPOST_TZ`, por defecto `America/Santiago`). Los eventos con hora se guardan en UTC y conservan la zona de creación o edición. En los eventos de día completo, la fecha final se incluye. Los datos se guardan en `DATA_DIR/calendar.json` o `calendar.mock.json` en simulación. Cada evento tiene un identificador estable, versión y fechas de creación y actualización. La sincronización con proveedores externos queda pendiente.

**Sincronizar** permite descargar una copia .ics o crear un enlace de lectura para [añadirlo a Google Calendar desde una URL](https://support.google.com/calendar/answer/37100?hl=es). Usa la instalación pública con HTTPS. Se incluyen las fechas y los títulos de citas y lanzamientos, y la red y hora de las publicaciones programadas. Los cambios se hacen en FlashReply. La frecuencia de actualización depende del lector.

El enlace está desactivado inicialmente. Quien lo tenga puede leer esa agenda. No lo incluyas en capturas ni en registros de tráfico. **Desactivar enlace** impide nuevas consultas, aunque un lector puede conservar su copia. La clave se guarda en `DATA_DIR/agenda.key` o `agenda.mock.key`. Si restauras una copia antigua del volumen, revisa y desactiva los enlaces que ya no deberían funcionar.

## Sala de lanzamiento

En **Lanzamientos › Sala de lanzamiento** (`/lanzamientos`) cada campaña de Publicar tiene una sala. También puedes usar **+ › Nuevo lanzamiento**. Abre la sala desde la lista, el buscador o el calendario. La fecha se modifica en **Editar lanzamiento** y no mueve las publicaciones programadas.

- **Plan**. Añade, edita, marca o quita tareas. El avance corresponde a las tareas marcadas. Guarda las notas y el presupuesto previsto en CLP, USD o EUR con **Guardar cambios**. Es un dato de planificación y no genera gasto.
- **Contenido**. Vincula una página de descarga, revisa los borradores y las publicaciones o prepara una publicación con la campaña seleccionada. Puedes subir archivos o elegirlos de la biblioteca. La primera imagen vinculada sirve de portada. Los audios WAV, MP3, FLAC, AIFF y OGG quedan privados. Para borrarlos desvincúlalos primero y abre **Publicar › Audios**. Desvincular conserva el original.
- **Contactos**. Selecciona DJs, sellos y otros contactos de Networking. Marca los envíos manualmente. La sala no envía música ni mensajes.
- **Resultados**. Las métricas se consultan para las piezas publicadas en Instagram, salvo historias. Se reutiliza la caché de 10 minutos. Los importes de las promociones que coinciden por publicación se separan por moneda. Los avisos a las 24 y 72 horas aparecen durante un día para publicaciones del historial reciente. El selector **Ahora / 24 horas / 72 horas** permite comparar las métricas de Instagram a la misma edad de cada publicación. Las capturas se guardan en el historial de publicaciones, únicamente para las asociadas a campañas. El servidor consulta hasta seis publicaciones por minuto. Si falla, vuelve a intentar cada diez minutos durante dos horas. Si se pierde ese plazo, se indica la falta de datos. La atribución de descargas y el gasto siempre muestran acumulados actuales.
- **Atribución**. Vincula la misma página que usaste en el botón del DM. La sala cuenta registros con consentimiento y solicitudes de esos registros a partir de los últimos 50 intentos conservados por contacto. La referencia identifica el enlace, incluso si se reenvía. Los totales de la página incluyen otras fuentes y aplican sus propias reglas de recuento. No se infieren orígenes para enlaces antiguos o sin referencia.

## Privacidad y almacenamiento

Las rutas públicas `/privacidad` y `/eliminar-datos` están enlazadas desde el acceso y las páginas de descarga. Dirigen las solicitudes al equipo por Instagram en @doblesmusic o al correo configurado en `PRIVACY_EMAIL`. Las solicitudes se atienden manualmente. Antes de publicar, revisa el contacto, los textos y los procesos de conservación y eliminación con el responsable del servicio.

En **Ajustes** se muestra el espacio que el sistema de archivos informa para el volumen de datos, con una advertencia por debajo de 600 MB. El proveedor puede aplicar cuotas adicionales. Los archivos de descarga en R2 se contabilizan aparte.

## Anuncios y modo de desarrollo

Si Meta responde con el subcódigo `1885183` al crear el anuncio, la campaña y el conjunto se conservan en pausa. Abre el Administrador de anuncios desde **Promocionar** o **Mis anuncios**. Busca el identificador del conjunto si Meta no lo selecciona, elige la publicación existente y revisa fechas y presupuesto. La activación de estas promociones se gestiona en Meta. El flujo habitual solo activa la campaña si se solicitó y se creó el anuncio.

## Publicar y programar

En **Contenido › Publicar › Instagram** puedes preparar la publicación y sus respuestas en el mismo flujo.

1. **Publicación**. Sube un reel, una foto, una historia o un carrusel de 2 a 20 archivos. Añade la descripción y elige publicar ahora o programar en la zona horaria configurada con `REPOST_TZ`.
2. **Automatización**. Puedes omitir este paso. Si lo activas, elige las palabras clave, la frecuencia y la respuesta. El botón del DM puede llevar a una página de descarga activa. «Simular respuestas» mantiene la publicación real en Instagram. Las historias y los reels de prueba pasan directo a la revisión.
3. **Revisar**. Comprueba la cuenta, la audiencia, los archivos preparados, la hora y el cupo. Puedes volver a editar antes de confirmar.

**Editar reel** aparece al elegir un archivo de video local de al menos tres segundos. Permite recortar entre 3 y 90 segundos, añadir hasta tres líneas de texto y conservar, silenciar o reemplazar el audio por una pista propia. Prepara una copia vertical MP4 de 720 × 1280, centrada, y revisa el resultado antes de usarla. La conversión se carga bajo demanda y usa WebCodecs del navegador. La disponibilidad de H.264 y AAC depende del dispositivo. Los cambios se incorporan al video al preparar la copia.

**Reels**. Elige un fotograma en segundos o sube una portada que se exportará a 1080 × 1920. Al preparar el video y en la revisión final puedes elegir **Reel normal** o **Reel de prueba**. Al seleccionar la prueba puedes pulsar **Publicar reel de prueba** o **Programar reel de prueba** desde el formulario. Después de confirmar se valida la audiencia antes de enviar el reel. **Revisar sin publicar** sigue disponible como paso opcional. Si cambias la audiencia en la revisión, FlashReply la comprueba de nuevo sin volver a subir el video. El reel normal permite activar o desactivar el feed. Un **reel de prueba es una publicación real** dirigida inicialmente a personas que no te siguen. Por defecto tú decides en Instagram si compartirlo con seguidores. También puedes dejar esa decisión a Instagram según el rendimiento. Si Meta rechaza la prueba, la app conserva la audiencia al reintentar.

**Fotos y carruseles**. Las fotos locales se exportan a JPG con un marco común de 4:5, 1:1 o 1,91:1. Puedes ajustar sin cortar con fondo de color o rellenar con zoom y desplazamiento. Cambia el orden arrastrando las miniaturas o con las flechas. La primera lámina define la portada. Los videos y enlaces se envían sin adaptar y el recorte de Instagram puede variar.

**Opciones**. Puedes etiquetar cuentas, añadir texto alternativo por foto, invitar hasta tres colaboradores, indicar el ID de un lugar de Facebook o nombrar el audio original de un reel. Meta valida la compatibilidad con la cuenta cuando se publica.

### Biblioteca, borradores y campañas

En **Contenido › Publicar › Biblioteca**, usa **Subir archivos** para guardar originales en la cuenta. Desde Instagram también puedes guardar una publicación en preparación con **Guardar borrador**. En otro dispositivo inicia sesión en el mismo servidor y abre **Borradores** en la red correspondiente. Las respuestas vuelven a simulación y TikTok vuelve a pedir la privacidad. Puedes actualizar el borrador o guardar una copia. Si otro equipo lo modificó antes, guarda una copia para conservar tu versión.

Usa **En este navegador › Importar** en el navegador donde preparaste el material anterior. La copia de IndexedDB se conserva. Los originales privados están bajo `DATA_DIR/library/` y el catálogo en `DATA_DIR/library.json`. En simulación se usan `library.mock/` y `library.mock.json`. Conserva ambas rutas en el volumen persistente y en las copias de seguridad. La biblioteca utiliza la sesión compartida de esta instalación. R2 sigue reservado para las páginas de descarga.

Cada original admite hasta 300 MB. Las cargas se dividen en fragmentos de 4 MB y se reutiliza el archivo si coincide el contenido. Tras una interrupción elige de nuevo el archivo o pulsa **Reanudar carga**. La siguiente carga limpia los fragmentos sin actividad de más de siete días. Los originales se conservan al cancelar o terminar una publicación. Un archivo o campaña con borradores asociados queda protegido hasta quitar esas referencias.

Con **Nueva campaña** guarda el nombre, la fecha de lanzamiento, hasta diez enlaces, la descripción, las palabras clave y las respuestas. Usa `{lanzamiento}` y `{enlace}` para insertar el nombre y el primer enlace. **Aplicar plantilla** copia el texto al editor. La fecha del lanzamiento es informativa. Al programar se guarda una copia de los ajustes y los cambios en la campaña no afectan lo aprobado.

### Programar varios reels

1. En Instagram selecciona la campaña opcional, abre la biblioteca, marca videos y elige **Preparar N reels**. Cada lote admite hasta 60 videos. Las propuestas iniciales son reels de prueba manuales los lunes, miércoles y viernes a las 19:00 en la zona de la cuenta.
2. Ajusta los días, la hora y la plantilla. **Proponer horarios** omite eventos y horas ocupadas durante los próximos 60 días. Las horas editadas se conservan. **Aplicar a seleccionados** respeta las excepciones individuales. Usa un fotograma o una foto de la biblioteca como portada.
3. **Guardar borradores** conserva los seleccionados para más tarde. **Guardar y revisar** comprueba cada pieza y muestra los errores por separado. Solo se pueden confirmar los reels revisados sin errores. Para respuestas reales elige esa opción en la fila y confirma el envío.
4. La revisión caduca en 30 minutos o si se reinicia el servidor. Vuelve a revisar para continuar. Cada borrador de lote conserva una referencia en la cola para evitar repetir una programación si falla la conexión. En **Programadas** puedes comprobar el resultado.

Al recibir el identificador de Instagram, el servidor activa la regla y la guarda en **Comentarios y DMs**. Si falla la activación, en **Contenido › Programadas › Historial** puedes usar **Reintentar envío**. Esto revisa los comentarios desde la publicación original sin volver a publicarla. Las programadas se pueden cancelar y las publicaciones fallidas se pueden reintentar o descartar.

- **Instagram no tiene agenda por API**: el servidor guarda la publicación en `data/publish.json` (en el volumen) y la publica él mismo a la hora. Sigue programada después de reiniciar o desplegar. Si el servidor estuvo apagado más de 12 h después de la hora, no la publica solo: queda como «No salió a su hora» para que decidas.
- **Reinicios a mitad**: si se reinicia antes de pedirle a Meta que publique, se reintenta sola; si fue justo después, queda como fallida con el aviso de revisar en Instagram, para no publicarla dos veces.
- **Archivos**: Meta descarga cada foto o video desde una URL pública. Los que subes quedan en `data/publish-media/` y se ofrecen en `PUBLIC_URL/publish-media/<nombre aleatorio>` hasta publicarse o cancelarse; después se borran (los que nadie usó, a las 24 h). **Sin `PUBLIC_URL` solo se puede publicar con enlaces https.**
- **Lo que pide Meta** (la pantalla avisa antes de subir): fotos JPG de hasta 8 MB, entre 4:5 y 1.91:1 (PNG y WebP se convierten a JPG en el navegador; HEIC hay que exportarlo como JPG); reels de 3 s a 15 min y hasta 300 MB; historias de video hasta 60 s y 100 MB; carrusel recortado a la proporción del primero; descripción de hasta 2.200 caracteres y 30 hashtags.
- **Lo que la API no permite**: historias con texto, stickers, música, enlaces o encuestas; filtros; música de la biblioteca de Instagram en reels; etiquetas de productos. Eso hay que hacerlo desde la app.
- Cupo de Meta: 100 publicaciones por API cada 24 h (un carrusel cuenta como una; las resubidas también cuentan). Si está lleno, la publicación espera y se reintenta cada hora.
- Requiere el permiso de publicar contenido: `instagram_business_content_publish` (o `instagram_content_publish` con token `EAA`), el mismo de la resubida.

## Publicar en TikTok

Contenido › **Publicar › TikTok**. Conectas tu cuenta de TikTok una vez («Conectar TikTok», Login Kit) y desde ahí subes un video, escribes la descripción y eliges **Publicar ahora** o **Programar**, igual que en Instagram. Aparece en Programadas e historial con «TikTok · Video». Usa la [Content Posting API](https://developers.tiktok.com/docs/en/content-posting-api-overview) en modo Direct Post (`server/src/tiktok.js`).

- **Antes de que TikTok audite tu app**: todo se publica en «Solo yo», la cuenta tiene que estar **en privado** al publicar (si no, TikTok responde `unaudited_client_can_only_post_to_private_accounts`) y solo 5 cuentas pueden publicar cada 24 h. Cuando TikTok apruebe la app, agrega `TIKTOK_AUDITED=1` y se habilitan Todos, Amigos y Seguidores. Lo que ya se publicó en privado no cambia solo: eso se hace en la app de TikTok.
- **Lo que pide TikTok en la pantalla** ([guías](https://developers.tiktok.com/docs/en/content-sharing-guidelines)): se muestra la cuenta, se leen sus opciones cada vez, la privacidad se elige a mano (ninguna marcada), comentarios, dúos y stitch parten apagados (y quedan grises si la persona los apagó en TikTok), la divulgación de contenido comercial es opcional (Tu marca / Contenido de marca, que no puede ser «Solo yo») y el aviso de la Confirmación de uso de música va antes del botón.
- **Archivos**: el servidor sube el video a TikTok por partes desde `data/publish-media/` (no hace falta que TikTok lo descargue). Solo archivos subidos: TikTok no acepta enlaces de dominios no verificados.
- **Tokens**: en `data/tiktok.json` (en el volumen). El de acceso dura 2 h y se renueva solo; la conexión vence a los 180 días sin uso y hay que conectar de nuevo. «Desconectar» revoca el acceso en TikTok.
- **Reinicios a mitad**: si se reinicia antes de terminar de subir, se reintenta sola; si TikTok ya tenía el video, queda como fallida con el aviso de revisar en TikTok.

### Configurar la app en TikTok for Developers

1. En [developers.tiktok.com](https://developers.tiktok.com) crea una app (tipo web) y agrega los productos **Login Kit** y **Content Posting API**.
2. En Content Posting API activa **Direct Post**. Pide los scopes `user.info.basic` y `video.publish`.
3. En Login Kit agrega la **Redirect URI**: `PUBLIC_URL/tiktok/callback` (p. ej. `https://<tu-servicio>.up.railway.app/tiktok/callback`), exacta, sin `?` ni `#`.
4. Copia **Client key** y **Client secret** a Railway como `TIKTOK_CLIENT_KEY` y `TIKTOK_CLIENT_SECRET` (y `PUBLIC_URL`, si no está).
5. Envía la app a revisión y, aparte, pide la **auditoría** de Content Posting API para poder publicar en público.

## API del servidor

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/me` | Cuenta conectada |
| GET | `/api/media` | Últimas publicaciones |
| GET | `/api/bootstrap` | Estado, cuenta, configuración (con la ficha de cada reel) y automáticos en un solo pedido; las publicaciones se piden al abrir el selector y los comentarios al entrar en Enviar ahora |
| GET | `/api/media/:id/comments` | Comentarios con banderas (vencido, sin texto, ya enviado, repetido). Caché de 20 s compartida con los automáticos; `?fresh=1` la salta |
| POST / DELETE | `/api/manual` | Marca o desmarca un comentario como enviado a mano; devuelve los comentarios actualizados sin llamar a Meta |
| POST | `/api/jobs` | Inicia un envío `{items, mediaId, templates, publicReplies, button, dryRun}` |
| GET | `/api/jobs/:id` | Progreso |
| POST | `/api/jobs/:id/cancel` | Cancela |
| GET | `/api/automation` | Lista de automáticos (uno por reel, hasta 30 activos) |
| POST | `/api/automation` | Activa `{mediaId, keywords, includeMedia, intervalMin, templates, publicReplies, button, dryRun}` |
| POST | `/api/automation/stop` | Detiene el de `{mediaId}`, o todos si no se indica |
| GET | `/api/log` | Registro de envíos reales |
| GET | `/api/settings` | Configuración guardada de cada reel y el último abierto |
| PUT / DELETE | `/api/settings/reels/:mediaId` | Guarda u olvida la configuración de un reel |
| PUT | `/api/settings/last/:mediaId` | Recuerda el último reel abierto |
| GET | `/api/reposts` | Reglas, historial y estado de la resubida en curso |
| POST | `/api/reposts` | Resubir `{originalId, caption, graduation, thumbOffsetSec, dryRun}` |
| GET | `/api/reposts/metrics` | Métricas del original y de cada resubida |
| GET/PUT | `/api/reposts/schedule` | Resubida automática diaria `{enabled, time, dryRun, graduation, queue, hooks}` |
| POST | `/api/reposts/schedule/run` | Revisar y resubir ahora, con las mismas reglas |
| GET / POST | `/api/gates` | Páginas de descarga (con números) / crear `{title, artist, soundcloudUrl, downloadUrl, artworkUrl, description, commentPrompt, steps, askEmail, showPlayer, requireSoundcloud, file, fileName, enabled, slug}` (`downloadUrl` o `file`). También devuelve `soundcloud: {configured, redirectUri}` |
| PUT / DELETE | `/api/gates/:id` | Editar o borrar una página |
| GET | `/api/gates/soundcloud-info?url=` | Título, artista y carátula de un tema (oEmbed de SoundCloud) |
| GET | `/api/fans` | Lista de fans unida (descargas + comentarios) |
| DELETE | `/api/fans/:id` | Borra los datos que un fan dejó al descargar |
| GET | `/:code` o `/d/:slug` | Página pública de descarga (sin contraseña) |
| POST | `/:code/click/:action` | Cuenta un toque en `comment`, `like`, `repost` o `follow` |
| POST | `/:code/signup` | Registra el correo con consentimiento y devuelve un identificador del intento |
| POST | `/:code/soundcloud` | Guarda los datos (si aceptó) y lleva a autorizar SoundCloud con las acciones elegidas `do` y `comment` |
| GET | `/soundcloud/callback` | Regreso desde SoundCloud: hace las acciones, descarta el token y vuelve a la página |
| POST | `/api/gates/files?name=` | Sube el archivo de una página (el cuerpo es el archivo). Devuelve `{file, fileName, fileSize}` para guardarlo en la página |
| POST | `/api/gates/files/r2` y `/api/gates/files/r2/confirm` | Con R2: enlace prefirmado para subir `{name, size}` → `{file, uploadUrl}`; después revisa el archivo `{file, name}` |
| GET | `/:code/file?t=` | Archivo guardado en el servidor; sin permiso vigente vuelve a la página |
| GET / POST | `/:code/download` | Cuenta la descarga, guarda los datos si aceptó y redirige al archivo |
| GET | `/api/publish` | Publicaciones programadas e historial |
| POST | `/api/publish/media` | Sube una foto o video (el archivo tal cual en el cuerpo) |
| POST | `/api/publish` | Publica o programa `{kind, items, caption, shareToFeed, thumbOffsetSec, when, scheduledLocal, dryRun}` con `automation: { prefs, dryRun }` opcional para Instagram. Para TikTok, `{network: "tiktok", items, caption, tiktok: {privacy, allowComment, allowDuet, allowStitch, disclose, yourBrand, branded}, …}` |
| POST | `/api/publish/:id/cancel` | Cancela una programada o descarta una fallida |
| POST | `/api/publish/:id/retry` | Reintenta una publicación fallida |
| POST | `/api/publish/:id/automation/retry` | Reintenta solo la activación del envío de una publicación confirmada |
| GET | `/api/tiktok` | Si TikTok está configurado y conectado, y las opciones actuales de la cuenta |
| POST | `/api/tiktok/connect` | Devuelve la dirección para autorizar en TikTok `{returnTo}` |
| POST | `/api/tiktok/disconnect` | Revoca el acceso y olvida los tokens |
| GET | `/tiktok/callback` | Regreso desde TikTok (sin sesión; solo con el `state` creado en `/api/tiktok/connect`) |
| GET | `/api/compare` | Tu cuenta y las de la lista con sus números, el historial y si el token sirve (`?fresh=1` salta la caché de 30 min) |
| POST | `/api/compare/accounts` | Agrega `{username}` (también acepta `@usuario` o un enlace); la revisa en Meta antes de guardarla |
| DELETE | `/api/compare/accounts/:username` | Quita la cuenta y su historial |
| GET | `/api/stories` | Historias: configuración, últimos avisos, métricas guardadas y estado del webhook |
| PUT | `/api/stories/replies` | Guarda la respuesta automática `{enabled, dryRun, cooldownDays, mention, reply}` |
| POST | `/api/stories/subscribe` | Suscribe tu cuenta a los avisos de mensajes (token `IGAA`) |
| PUT | `/api/stories/insights` | Enciende o apaga la captura de métricas `{enabled}` |
| POST | `/api/stories/insights/run` | Captura las métricas ahora |
| GET / POST | `/webhooks/instagram` | Verificación y avisos de Meta (firmados con `X-Hub-Signature-256`) |

## Pruebas

```bash
npm test   # node --test en server/, usa la simulación: no llama a Meta
```

## Publicar en Railway (24/7)

Así el envío automático sigue aunque apagues la Mac.

1. En Railway: **New Project → Deploy from GitHub repo** y elige este repositorio. `railway.json` ya define build (`npm run build`), arranque (`node server/src/index.js`) y el chequeo de salud (`/healthz`).
2. **Agrega un Volume** al servicio, montado en `/data` (ahí quedan el registro de envíos, la configuración y el estado del automático).
3. **Variables** (Settings → Variables):

   | Variable | Valor |
   | --- | --- |
   | `HOST` | `0.0.0.0` |
   | `DATA_DIR` | `/data` |
   | `APP_PASSWORD` | una contraseña larga (obligatoria: sin ella el servidor no arranca con `HOST=0.0.0.0`) |
   | `SESSION_SECRET` | una cadena aleatoria larga (si falta, las sesiones se pierden en cada reinicio) |
   | `IG_ACCESS_TOKEN` | el token (mismo que en `.env`) |
   | `IG_USER_ID` | el ID de la cuenta de Instagram |
   | `COMPARE_ACCESS_TOKEN` | opcional: token de Facebook (`EAA…`) solo para «Comparar cuentas» |
   | `COMPARE_IG_USER_ID` | opcional: el ID de tu cuenta de Instagram para ese token |
   | `IG_API_VERSION` | `v23.0` |
   | `SEND_DELAY_MS` | `3000` |
   | `RESUME_AUTOMATION` | `1` (reactiva el automático tras cada despliegue o reinicio) |
   | `PUBLIC_URL` | la URL del servicio, p. ej. `https://<tu-servicio>.up.railway.app` (respaldo para resubir reels y avisos de historias) |
   | `IG_WEBHOOK_VERIFY_TOKEN` | una cadena que inventas, la misma que pones en el webhook de tu app de Meta (historias) |
   | `IG_APP_SECRET` | el secreto de la app de Instagram, para verificar los avisos de Meta (historias) |
   | `TIKTOK_CLIENT_KEY` | opcional: Client key de tu app de TikTok (publicar en TikTok) |
   | `TIKTOK_CLIENT_SECRET` | opcional: Client secret de esa app |
   | `TIKTOK_AUDITED` | `1` solo cuando TikTok haya auditado la app (habilita publicar en público) |

4. **Settings → Networking → Generate Domain** para obtener la URL. Entra con `APP_PASSWORD`.
5. **Pasa el registro de la Mac**: en la app local, «Descargar respaldo»; en la de Railway, «Importar respaldo». Solo agrega lo que falta, nunca pisa ni borra. Sin esto, quienes ya recibieron mensaje volverían a aparecer como enviables.

### Usar el frontend local (u otro desplegado aparte) contra el servidor de Railway

El servidor de Railway ya sirve el frontend en su URL. Si además quieres usar el de tu Mac (o desplegarlo en otro dominio):

1. En Railway agrega `ALLOWED_ORIGINS` con el origen exacto del frontend, separados por coma. Para el local: `http://localhost:5180` (Vite usa siempre ese puerto).
2. En la Mac crea `web/.env.local` (fuera de git) con `VITE_API_URL=https://<tu-servicio>.up.railway.app` y reinicia `npm run dev`.

En ese modo la sesión viaja como token (`Authorization: Bearer`), porque los navegadores bloquean las cookies entre dominios. Sin `VITE_API_URL`, el frontend local sigue usando el servidor de la Mac.

Cada `git push` a `main` vuelve a desplegar. Con `RESUME_AUTOMATION=1` el automático vuelve solo, conservando desde cuándo estaba activo (así responde también a lo que llegó mientras se reiniciaba; el registro evita duplicados). Si se detuvo por un error de Meta, no se reactiva.

## Producción local

```bash
npm run build && npm start   # sirve web/dist desde el servidor en :3001
```
