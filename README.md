# ig-comment

App local para enviar **una respuesta privada (DM) con un enlace** a quienes comentaron un reel o post de Instagram, sin hacerlo a mano.

- `server/`: Node + Express. Guarda el token en `.env` y es el único que habla con Meta. Escucha solo en `127.0.0.1`.
- `web/`: React + Vite. Elegir la publicación, revisar comentarios, escribir el mensaje y enviar con progreso.

## Reglas de Meta que condicionan todo

Según la documentación de Meta (Private Replies):

- Solo se puede enviar **un mensaje por comentario**.
- El mensaje debe enviarse **dentro de 7 días** desde que se creó el comentario. La app marca los más antiguos y no los envía.
- Después de ese mensaje solo puedes escribir más si la persona responde (ventana de 24 h). Por eso **el enlace va en el primer mensaje**.
- Los comentarios con solo GIF pueden no aparecer en la API. La app los marca como "sin texto" cuando llegan sin texto.

## Uso rápido (sin token, datos simulados)

```bash
npm install
npm run dev:mock
```

Abre http://localhost:5173. Nada se envía ni se llama a Meta.

## Uso real

1. Necesitas una cuenta de Instagram **profesional** y una app en [Meta for Developers](https://developers.facebook.com/) con el producto *Instagram API con Instagram Login*.
2. Genera un token de acceso con los permisos de comentarios y mensajes (`instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`). Verifica los nombres exactos en la documentación de Meta, pueden cambiar.
3. Copia `.env.example` a `.env` y pon el token en `IG_ACCESS_TOKEN`.
   - Si el token empieza con `EAA` (Facebook / usuario del sistema, caso de apps con login unificado), pon también `IG_USER_ID` con el ID de la cuenta de Instagram. Se obtiene con `GET https://graph.facebook.com/v23.0/me/assigned_instagram_accounts`. Permisos: `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`.
   - Si empieza con `IGAA`, deja `IG_USER_ID` vacío.
4. `npm install && npm run dev` y abre http://localhost:5173.

El token **nunca** se envía al navegador ni se sube a git (`.env` está en `.gitignore`).

## Seguridad y buenas prácticas

- Empieza siempre con **Modo prueba** y luego con **Enviar solo 1**.
- Hay una pausa entre mensajes (`SEND_DELAY_MS`, mínimo 2 s) y el envío se detiene si Meta responde con límite de uso o token inválido.
- `data/sent.json` registra los envíos reales para no repetir comentario ni usuario. Está fuera de git.
- Envía solo a personas que comentaron pidiendo el enlace. Meta pide opt-in para escribir por mensajes.

## API del servidor

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/me` | Cuenta conectada |
| GET | `/api/media` | Últimas publicaciones |
| GET | `/api/media/:id/comments` | Comentarios con banderas (vencido, sin texto, ya enviado, repetido) |
| POST | `/api/jobs` | Inicia un envío `{items, template, dryRun}` |
| GET | `/api/jobs/:id` | Progreso |
| POST | `/api/jobs/:id/cancel` | Cancela |

## Producción local

```bash
npm run build && npm start   # sirve web/dist desde el servidor en :3001
```
