export function privacyPage(deletion, email = process.env.PRIVACY_EMAIL || '') {
  const title = deletion ? 'Eliminar mis datos' : 'Política de privacidad';
  const contact = /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)
    ? `<a href="mailto:${email}">${email}</a>` : '<a href="https://www.instagram.com/doblesmusic/">@doblesmusic en Instagram</a>';
  const body = deletion ? `
    <p>Para pedir al equipo de Doble S que elimine tus datos de FlashReply o dejar de recibir novedades, sigue estos pasos.</p>
    <ol>
      <li>Envía un mensaje privado a ${contact} con el asunto «Eliminar mis datos» o «Dar de baja mi correo».</li>
      <li>Indica el correo o usuario que usaste, la red y, si lo recuerdas, el lanzamiento o la publicación. No envíes contraseñas ni códigos de acceso.</li>
      <li>El equipo revisará tu solicitud y podrá pedirte que confirmes que controlas la cuenta o el correo. Te informará del resultado por el mismo canal.</li>
    </ol>
    <h2>¿Qué incluye la solicitud?</h2>
    <p>Puedes solicitar que se eliminen tu ficha, registros de descarga y datos identificables de interacciones que conserva FlashReply. Una baja de novedades solo afecta al envío de comunicaciones. Los contadores globales pueden mantenerse.</p>
    <p>El borrado en FlashReply no retira comentarios, mensajes o acciones de las plataformas externas. Para retirar permisos o modificar ese contenido, usa los ajustes de la cuenta correspondiente.</p>
    ` : `
    <p>Doble S usa FlashReply para gestionar sus redes sociales, organizar lanzamientos y ofrecer descargas. Puedes consultar, corregir o pedir que se elimine tu información escribiendo a ${contact}.</p>
    <h2>Al descargar un tema</h2>
    <p>Cuando se solicita tu correo, registramos tu aceptación para la descarga y las novedades indicadas en el formulario. Guardamos la página, la fecha y, cuando está disponible, la publicación de origen para medir los resultados. La ficha conserva hasta 50 intentos recientes.</p>
    <p>Si autorizas una conexión a SoundCloud, la aplicación usa el permiso para las acciones que elegiste y descarta el token después de ese proceso. El reproductor y los enlaces externos pueden comunicar datos de conexión a sus proveedores.</p>
    <h2>Al interactuar en redes</h2>
    <p>Procesamos identificadores, nombres de usuario, comentarios, menciones y respuestas a historias para responder y llevar un registro de envíos que evite duplicados. Las cuentas conectadas permiten gestionar publicaciones, anuncios y estadísticas según los permisos otorgados.</p>
    <h2>Acceso y conservación</h2>
    <p>El equipo usa proveedores de alojamiento y almacenamiento para operar el servicio. Las redes conectadas, como Instagram, TikTok y SoundCloud, procesan las acciones según sus propias políticas. El panel utiliza información de sesión y preferencias en el navegador.</p>
    <p>Los registros de contacto y de envíos pueden conservarse hasta su eliminación por el equipo. Puedes retirar tu consentimiento para recibir novedades o solicitar la eliminación en cualquier momento.</p>
    `;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${title} · FlashReply</title><style>
    :root{color-scheme:light dark;font:17px/1.65 system-ui,sans-serif;background:#fafafa;color:#25252b}
    main{margin:auto;max-width:43rem;padding:clamp(1.2rem,5vw,4rem) 1.4rem}header{font-weight:700}
    h1,h2{letter-spacing:-.035em;line-height:1.12}h1{font-size:clamp(2rem,6vw,3rem)}h2{margin-top:2rem;font-size:1.35rem}
    a{color:#6242cd;text-underline-offset:.2em;overflow-wrap:anywhere}li{padding:.45rem}footer{margin-top:2rem;padding-top:1rem;border-top:1px solid #8885}
    @media(prefers-color-scheme:dark){:root{background:#17171b;color:#f4f4fa}a{color:#c9bdff}}
    </style></head><body><main><header>FlashReply · Doble S</header><h1>${title}</h1>${body}
    <footer>${deletion ? '<a href="/privacidad">Política de privacidad</a>' : '<a href="/eliminar-datos">Cómo eliminar mis datos</a>'}</footer></main></body></html>`;
}
