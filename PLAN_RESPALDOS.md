# FlashReply · Plan de implementación de respaldos automáticos

**Estado** — Propuesta pendiente de implementación · 29 de diciembre de 2026.

## Objetivo

Poder recuperar FlashReply si se pierde el volumen de Railway o se elimina información por error. La primera entrega debe permitir reconstruir en un entorno vacío un show con sus abonos, gastos, saldo pendiente y contacto, además de las campañas y el historial de envíos.

Hoy **Ajustes → Descargar respaldo** exporta el registro de envíos. Mantener esa función y llamarla **Exportar registro de envíos** para distinguirla del respaldo general.

## Decisiones propuestas

| Aspecto | Comportamiento |
| --- | --- |
| Frecuencia | Una copia diaria a las 03:00 de Chile continental, con la zona `America/Santiago`. Permitir también **Respaldar ahora**. |
| Conservación | Mantener las últimas 30 copias diarias verificadas. Un fallo o una copia manual no desplaza una diaria. Conservar las manuales 30 días. |
| Destino | Un bucket privado de Cloudflare R2, independiente del volumen de Railway y del bucket de descargas públicas. |
| Protección | Comprimir y cifrar antes de subir. Guardar la clave de recuperación fuera del bucket y conservar una copia independiente de Railway. |
| Avisos | Mostrar fallos en Ajustes y en la campana. Alertar también si pasan más de 26 horas sin una copia diaria verificada. |
| Recuperación | Validar en un directorio aislado, mostrar el impacto y pedir confirmación antes de reemplazar datos. Mantener pausadas las acciones externas. |

El objetivo es perder como máximo las últimas 24 horas de cambios si la copia diaria se completa. Mostrar siempre la fecha real del último punto recuperable. Medir el tiempo necesario para recuperar datos y archivos en el primer simulacro.

## Qué se respalda

Inventario de producción bajo `DATA_DIR`. Usar una lista explícita de archivos permitidos.

| Grupo | Archivos | Entrega |
| --- | --- | --- |
| Calendario, cobros y Networking | `calendar.json` y `contacts.json`. Los fees, abonos, gastos, recordatorios y vínculos al pagador están dentro de los eventos. | 1 |
| Fans y descargas | `fans.json`, `gates.json`. Conservar consentimientos, atribución y referencias a archivos. | 1 |
| Biblioteca y lanzamientos | `library.json`, `publish.json`. Incluyen campañas, salas, borradores, cola, historial y capturas de métricas. | 1 |
| Mensajes, reglas y actividad | `sent.json`, `settings.json`, `automation.json`, `story-replies.json`, `story-insights.json`. | 1 |
| Resubidas, anuncios y comparaciones | `reposts.json`, `repost-schedule.json`, `ads.json`, `compare.json`. | 1 |
| Multimedia | Originales de `library/`, archivos necesarios de `publish-media/`, descargas de `gate-files/` y objetos de R2 vinculados a páginas. | 2 |

**Exclusiones** — Omitir credenciales de TikTok (`tiktok.json`), enlaces privados de calendario (`agenda.key`), variables de entorno, sesiones, claves, datos de simulación, cargas incompletas, temporales y `tmp-videos/`. Revisar los campos de los archivos admitidos para excluir credenciales incrustadas. Documentar cómo volver a conectar cuentas y generar un enlace nuevo de calendario.

Los archivos que solo existen en el navegador requieren importación a la biblioteca. Los enlaces externos se recuperan como referencias. Corregir el mensaje de cobertura en Ajustes si falta el original de un video o una descarga.

## Orden de implementación

### 1. Crear y comprobar una copia manual de datos

- [ ] Crear un módulo de respaldos en `server/src/`. Separar la lectura de datos, el almacenamiento remoto y la restauración. Permitir un destino local temporal para pruebas.
- [ ] Configurar `BACKUP_ENABLED` desactivado por defecto, el bucket y credenciales exclusivos, la zona, la hora, la retención y una clave de cifrado versionada. Incluir solo nombres y ejemplos vacíos en `.env.example`.
- [ ] Coordinar una pausa breve de escrituras, esperar las colas pendientes y copiar los JSON a un espacio temporal. Liberar las escrituras antes de comprimir o transferir. Si algún archivo cambia durante la captura, repetirla.
- [ ] Validar el contenido y crear un manifiesto con identificador, fecha, versión del formato, versión de la app, cobertura, tamaños, recuentos y huellas de integridad. Diferenciar una función nunca usada de un archivo previamente existente que desapareció.
- [ ] Comprimir y cifrar con una biblioteca mantenida de cifrado autenticado. Subir al destino privado, volver a descargar, descifrar y verificar el contenido antes de marcar la copia como recuperable. Limpiar temporales incluso si falla.

**Criterio de cierre** — Desde un entorno vacío se puede localizar y leer la copia usando únicamente el almacenamiento externo, la clave de recuperación y la herramienta de restauración. Un archivo corrupto o una clave incorrecta detiene la operación.

### 2. Automatizar y supervisar

- [ ] Programar la tarea desde el arranque del servidor, independiente de la conexión con Meta. Usar la fecha local como identificador de la copia diaria y un bloqueo compartido para evitar duplicados por reinicio o concurrencia.
- [ ] Al arrancar, comprobar si falta la última ejecución vencida. Recuperarla una vez y registrar la hora real. Probar cambios de hora de Chile.
- [ ] Reintentar fallos transitorios a los 5, 15 y 60 minutos. Guardar el estado del intento y la causa resumida sin datos personales ni secretos.
- [ ] Aplicar la retención solo después de verificar una copia nueva. Ante errores de listado o verificación, conservar las anteriores. Separar el permiso de eliminación del proceso que genera las copias.
- [ ] Avisar por la campana y Ajustes. Para detectar una caída total de Railway, incorporar un monitor externo independiente y definir un canal de aviso antes de activarlo.

**Criterio de cierre** — Un reinicio, dos disparos simultáneos y una caída simulada de R2 no duplican la copia diaria ni eliminan el último respaldo válido.

### 3. Recuperar sin duplicar acciones

- [ ] Preparar primero una herramienta de recuperación fuera de la interfaz, utilizable aunque la app no arranque. Debe permitir listar, verificar y simular una restauración.
- [ ] Extraer en una ruta temporal vacía. Rechazar archivos inesperados, rutas fuera del destino, tamaños excesivos y versiones incompatibles. Verificar referencias entre eventos, contactos, campañas, publicaciones y páginas de descarga.
- [ ] Mostrar fecha, cobertura, datos posteriores que se perderían y archivos ausentes. Aplicar las solicitudes de eliminación o bajas posteriores a la copia antes de reactivar datos de fans. Conservar ese registro de bajas por separado.
- [ ] Para restaurar sobre una instalación activa, detener escrituras y tareas, guardar una copia previa verificable y pedir confirmación explícita. Si falla el reemplazo, volver al conjunto anterior. Reiniciar para recargar las cachés.
- [ ] Arrancar en modo de recuperación. Mantener suspendidos los envíos, respuestas, publicaciones y resubidas. Conciliar el registro de envíos y el estado de las redes antes de reanudar. Marcar para revisión toda acción cuyo resultado sea incierto.

**Criterio de cierre** — El simulacro recupera los saldos y registros de prueba sin enviar DMs, publicar contenido, activar anuncios ni repetir acciones ya realizadas. También se prueba volver al estado previo.

### 4. Integrar Ajustes y lanzar la primera entrega

- [ ] Añadir **Ajustes → Copias de seguridad** con último éxito, próxima ejecución, tamaño, duración, alcance y estado de cada copia. Mostrar **Solo datos** mientras falte la segunda entrega.
- [ ] Ofrecer **Respaldar ahora**, **Descargar copia cifrada**, **Verificar** y **Restaurar**. Proteger las rutas con sesión administrativa, exigir nueva confirmación de identidad para restaurar y registrar las operaciones.
- [ ] Probar primero con datos ficticios. Después verificar una copia manual real en un entorno aislado, habilitar el horario y comprobar las dos primeras ejecuciones automáticas.
- [ ] Dejar una guía de recuperación accesible fuera de Railway, sin claves en el repositorio. Repetir el simulacro al menos trimestralmente y al cambiar el formato.

### 5. Segunda entrega · Archivos multimedia

- [ ] Medir volumen, crecimiento diario y coste estimado antes de activar la copia de archivos. Priorizar originales únicos y material de publicaciones pendientes.
- [ ] Transferir por partes, con concurrencia limitada y reanudación. Reutilizar archivos idénticos verificados. Mantener una copia independiente de los objetos que ya viven en el bucket de descargas.
- [ ] Asociar cada respaldo de datos con su inventario de archivos. Marcar **Multimedia incompleta** si falla algún original. No eliminar un objeto mientras alguna copia conservada lo necesite.
- [ ] Recuperar una campaña con portada, reel, audio y descarga. Comprobar que los archivos se abren, los vínculos son correctos y la recuperación funciona sin acceso al almacenamiento original.

## Prueba de aceptación de Cobros

Crear un show ficticio por **$500.000 CLP**, con un abono de **$200.000**, un gasto de **$50.000** y una productora vinculada. Guardar la copia, modificar los datos y restaurar en otro entorno.

- [ ] El saldo por cobrar vuelve a **$300.000**. El gasto se conserva por separado.
- [ ] El evento aparece en el calendario, en Cobros y en la ficha de la productora.
- [ ] Se conserva la fecha elegida para volver a preguntar por el pago.
- [ ] Marcar el saldo como pagado en el entorno de prueba agrega un solo abono y retira el aviso.

**Primer paso al retomar** — Construir la copia manual de datos y demostrar su recuperación en un directorio vacío. Activar la programación únicamente después de superar ese simulacro.
