# Mensajes privados: propuesta (fase 1)

Estado: **aprobada**. Fase 2 hecha: `supabase/direct_messages.sql` (esquema definitivo; el de aquí es orientativo), `src/lib/e2ee.js`, `src/lib/directMessagesService.js` y sus tests (`npm run test:messages`). Fases 4 y 5 hechas: nativa, fotos cifradas alojadas en ImgBB (`src/lib/encryptedImageHost.js`), no en Supabase Storage, tarjetas y «Enviar a». Fase 3 hecha: web en `src/pages/messages/`, con prueba de navegador (`npm run test:messages:browser`) sobre el laboratorio local `scripts/messages-lab/`.

## 1. Lo que he encontrado en el proyecto

| Qué | Estado real |
|---|---|
| `chat_messages`, `chat_conversations`, `connections`, `connection_requests` | **No existen** en la base de datos. Solo queda el código que las usaba. |
| `user_blocks` | **Tampoco existe**. «Usuarios bloqueados» en Ajustes (web y nativa) llama a una tabla inexistente: hoy bloquear no funciona. |
| `profiles.user_id` | No existe: el id del usuario es `profiles.id`. Varias funciones antiguas de `socialDiscoveryService` usan la columna equivocada. |
| Denuncias | No hay tabla, y los textos legales enlazan a `/report`, que no está en el router de la web. |
| Push | `send-push`, `richPush.ts` y `sw.js` sirven. Los trabajos de entrega van ligados a `notifications`, así que hay que ampliarlos. |
| `SendSheet`, `SendDialog`, `sendToChats` | Aprovechables tal cual; cambia el interior de `sendToChats`. |

### Restos viejos: qué propongo

- **Borrar**: `src/pages/Chat.jsx` y `Chat.css`, `src/components/chat/`, `src/pages/Connections.jsx` y su CSS, y en `socialDiscoveryService` las partes de chat y conexiones (web y nativa). `Chat.jsx` además llama a Groq desde el navegador y sube las imágenes a ImgBB, que es público.
- **Reescribir**: las funciones de bloqueo de `socialDiscoveryService` (tabla nueva, columna correcta). Así Ajustes > Bloqueados empieza a funcionar.
- **Redirigir**: `/chat`, `/chat/:id` y `/connections` → `/messages`.
- **No tocar**: Espacios y `LiveChat`.
- `CompareProfiles.jsx` usa comprobaciones de bloqueo y conexión: se adapta, no se borra.

## 2. Librerías de cifrado

`react-native-libsodium` **no es viable hoy** con Expo SDK 58 / RN 0.88:

- En iOS no compila con RN 0.88.1: usa `RCTCxxBridge`, que RN 0.88 eliminó ([#110](https://github.com/serenity-kit/react-native-libsodium/issues/110), abierto).
- En Android falla al compilar en Windows por las rutas de CMake ([#79](https://github.com/serenity-kit/react-native-libsodium/issues/79), [#80](https://github.com/serenity-kit/react-native-libsodium/issues/80), abiertos). Tú compilas en Windows.
- `libsodium-wrappers` en JS depende de WebAssembly, que Hermes no ofrece.

**Propuesta: las mismas librerías JS en las dos apps**

| Pieza | Para qué |
|---|---|
| `@noble/curves` | X25519 y Ed25519 |
| `@noble/ciphers` | XChaCha20-Poly1305 y XSalsa20-Poly1305 (el de `crypto_box`) |
| `@noble/hashes` | BLAKE2b, SHA-256 y Argon2id |
| `expo-crypto` 58.x (nativa) | Aleatoriedad segura del sistema. **Módulo nativo: obliga a un rebuild.** |
| `expo-secure-store` | Ya está instalado |
| `libsodium-wrappers-sumo` (solo desarrollo) | En los tests, para comprobar que nuestros bytes son idénticos a los de libsodium |

Ventajas: un solo `e2ee.js` idéntico en web y nativa, formatos compatibles con libsodium (se puede cambiar más adelante sin migrar mensajes) y tests en Node sobre el mismo código que se ejecuta en las apps.

Pegas:

- Es más lento que el código nativo. El diseño evita casi toda la criptografía de clave pública al abrir un chat, pero hay que **medirlo en tu móvil** en la fase nativa.
- Las librerías noble tienen auditorías independientes, pero su Argon2 está expresamente fuera de la auditoría de `noble-hashes`. Por eso contrasto su salida con la de libsodium.

### ¿Y Signal (doble ratchet)?

No lo recomiendo ahora. La librería oficial (`@signalapp/libsignal-client`) está hecha para Node y escritorio, sin versión para navegador ni React Native. Habría que implementar el protocolo a mano o mantener módulos nativos propios.

| | Esquema simple (propuesto) | Doble ratchet |
|---|---|---|
| El servidor no puede leer | Sí | Sí |
| Si roban la clave de un dispositivo | Se leen todos los mensajes a los que ese dispositivo tenía acceso | Solo los que sigan guardados, y se recupera con el tiempo |
| Historial en otro dispositivo | Natural | Necesita un sistema aparte |
| Riesgo de errores propios | Bajo | Alto |

Cada mensaje lleva un número de versión, así que cambiar más adelante es posible.

## 3. Diseño del cifrado

### El punto débil que hay que cerrar

Si el servidor solo guarda una lista de claves públicas, un administrador puede añadir un «dispositivo» falso a tu cuenta y recibir copia de todo lo nuevo. El cifrado sería perfecto y aun así leería los mensajes. Por eso añado una pieza a tu esquema: **cada dispositivo tiene que estar firmado por la identidad de la cuenta**, y esa clave el servidor no la tiene.

### Claves

| Clave | Tipo | Dónde está la parte privada |
|---|---|---|
| Identidad de la cuenta | Ed25519 | En tus dispositivos aprobados y en la copia cifrada |
| Historial de la cuenta | X25519 | Igual |
| Dispositivo | X25519 | Solo en ese dispositivo. Nunca sale. |

- La identidad firma la clave de historial y la de cada dispositivo. Los clientes **ignoran** cualquier clave sin firma válida.
- Cada cliente recuerda la identidad de la otra persona la primera vez que la ve. Si cambia, avisa y deja de enviar hasta que lo confirmes.
- Esto matiza tu regla de que «la clave privada nunca sale del dispositivo»: se cumple para la de dispositivo. Las dos de cuenta sí viajan, siempre cifradas, porque son las que permiten recuperar el historial.

### Enviar un mensaje

1. Se genera una clave aleatoria `K` de 32 bytes.
2. El contenido (texto, tipo, respuesta, tarjeta, claves de imagen) se rellena hasta un tamaño estándar y se cifra con XChaCha20-Poly1305. Los datos autenticados incluyen versión, conversación, mensaje, autor, dispositivo y número de edición: el servidor no puede mover un mensaje a otro chat ni cambiarle el autor.
3. `K` más un hash del mensaje cifrado se envuelve con `crypto_box` para cada dispositivo firmado de los dos y para las dos claves de historial.

Uso `crypto_box` y no `crypto_box_seal` porque `seal` es anónimo: el servidor podría fabricar mensajes a nombre de otra persona. Con `crypto_box` solo puede haberlo hecho el dispositivo emisor. Además, el cálculo caro se hace una vez por pareja de dispositivos y se reutiliza, así que abrir 40 mensajes no son 40 operaciones de clave pública.

Las claves envueltas van en la propia fila del mensaje (`key_wraps`), no en una tabla `message_keys`: una escritura, una lectura y un evento por mensaje en lugar de 6 u 8.

- **Editar**: contenido nuevo, `K` nueva y número de edición mayor.
- **Borrar**: se vacían el contenido y las claves en el servidor; queda «Mensaje eliminado».
- **Reacciones**: cifradas con una clave derivada de la del mensaje. Una por persona y mensaje.
- **Respuestas**: solo se guarda, cifrado, el id del mensaje citado. Si se borra el original, la cita también muestra «Mensaje eliminado».
- **Imágenes**: se reducen, se cifran con una clave por archivo y se suben a un bucket privado. La miniatura va cifrada igual. Al recodificar se quitan los metadatos (ubicación, cámara).

### Dónde se guardan las claves

- **Nativa**: `expo-secure-store`.
- **Web**: IndexedDB, cifradas con una clave AES no extraíble de WebCrypto. Impide copiarlas, pero un script malicioso dentro de la página podría usarlas mientras esté abierta.
- Safari puede borrar los datos de una web que no se visita en días. La PWA instalada lo evita en gran parte; la copia de seguridad cubre el resto.
- Con varias cuentas en el mismo móvil, cada una tiene sus claves. Cambiar de cuenta las conserva; cerrar sesión las borra, avisando antes si no hay copia.

### Dispositivo nuevo

Hasta aprobarse, no recibe ni envía mensajes. Se aprueba de dos maneras:

1. **Con la frase de recuperación.**
2. **Desde otro dispositivo**: escaneas un QR (o escribes un código largo). No uso un código de 6 cifras: un servidor malicioso podría probar claves hasta que coincidiera.

En ambos casos recupera **todo el historial**, también lo posterior a crear la copia, porque cada mensaje se envuelve también para la clave de historial.

### Frase en lugar de PIN corto

Con un PIN de 6 cifras hay un millón de combinaciones. Quien tenga la base de datos puede probarlas todas sin límite de intentos, y Argon2id solo lo retrasa horas o días. **No cumpliría «ni yo como administrador puedo leerlos».** WhatsApp y Signal pueden usar PIN porque tienen hardware especial que limita los intentos.

Propongo una **frase generada por la app de 8 palabras en español** (lista BIP39 de 2048 palabras, 88 bits), protegida con Argon2id. Aun conociendo los parámetros, probarlas todas es inviable.

**Si pierdes la frase:**

- Con algún dispositivo aprobado, no pasa nada: generas otra desde él.
- Sin ninguno, el historial **se pierde para siempre**. Nadie puede recuperarlo, tampoco tú desde Supabase. Puedes restablecer los mensajes: identidad nueva, chats vacíos para ti, y tus contactos ven un aviso de que tu código de seguridad ha cambiado.

Cambiar la contraseña de la cuenta no afecta a nada de esto.

### Código de seguridad

60 cifras calculadas con las identidades de los dos, y un QR. No cambia al añadir dispositivos, solo si alguien restablece su identidad. Los dispositivos nuevos muestran una línea discreta en el chat.

## 4. Qué ve el servidor

| Sí ve | No ve |
|---|---|
| Quién habla con quién y cuándo | El texto |
| Cuántos mensajes y su tamaño aproximado | Las imágenes y miniaturas |
| Que un mensaje se editó, se borró o tiene reacciones, y de quién | Qué emoji es |
| Que un mensaje lleva archivos adjuntos | Si es texto o tarjeta, y cuál |
| Tus dispositivos (nombre, tipo, fecha, última vez) | A qué mensaje respondes |
| «Visto», silenciados, fijados, archivados y bloqueos | La frase y las claves privadas |
| Las señales de «escribiendo», de paso | |

Google, Apple y Expo ven en el push el nombre de quien escribe y a qué móvil va.

**Tres límites que conviene conocer:**

1. **Quien controla la web controla el código.** Tú, Vercel o quien robe tu cuenta de despliegue podríais publicar una versión que filtrara las claves. Es común a todo cifrado dentro de una web. En la app instalada es más difícil.
2. Al mostrar una tarjeta se descarga su portada, y al tocarla se abre el contenido. Esas peticiones sí llegan al servidor.
3. Quien recibe un mensaje siempre puede copiarlo o capturarlo.

**Moderación y textos legales.** La política de privacidad dice que OpenAI analiza «los textos que envías o publicas». Con los mensajes privados eso ya no será cierto. Al denunciar, la persona elegirá qué mensajes adjunta y se enviarán descifrados, avisándolo. Hay que actualizar los textos antes de publicar; te propondré la redacción. En iOS también habrá que revisar `ITSAppUsesNonExemptEncryption: false`.

## 5. Esquema SQL

```sql
-- Claves públicas. Cada dispositivo va firmado por la identidad de la cuenta.
user_identities (
  user_id uuid PK -> auth.users, identity_key bytea, history_key bytea,
  history_signature bytea, version int, created_at
)
user_devices (
  id uuid PK, user_id, name text, platform text, box_key bytea,
  signature bytea NULL,            -- NULL = pendiente de aprobar
  link_payload bytea NULL,         -- claves de cuenta cifradas para él; se borra al usarlas
  created_at, last_seen_at, revoked_at
)
key_backups (
  user_id uuid PK, kdf jsonb, salt bytea, nonce bytea, ciphertext bytea, updated_at
)

conversations (
  id uuid PK, kind text CHECK (kind IN ('direct')),   -- 'group' más adelante
  direct_key text UNIQUE,          -- los dos ids ordenados: impide chats duplicados
  created_by, created_at, last_message_at, last_message_id
)
conversation_members (
  conversation_id, user_id, PK (conversation_id, user_id),
  state text CHECK (state IN ('active','pending','rejected')),
  unread_count int, last_read_at, muted_until, pinned_at, archived_at
)

messages (
  id uuid PK,                      -- lo genera el cliente: reintentar no duplica
  conversation_id, sender_id, sender_device_id, version smallint, revision int,
  nonce bytea, ciphertext bytea,   -- NULL al borrar
  key_wraps jsonb,                 -- { id de dispositivo: clave envuelta }
  attachments text[],              -- rutas en Storage
  created_at, edited_at, deleted_at
)
INDEX messages (conversation_id, created_at DESC, id DESC)

message_reactions (
  message_id, user_id, PK (message_id, user_id),
  conversation_id, nonce bytea, ciphertext bytea, updated_at
)

user_blocks  (blocker_id, blocked_id, created_at, PK (blocker_id, blocked_id))
user_reports (id, reporter_id, reported_id, conversation_id, reason, evidence jsonb, created_at)
dm_settings  (user_id PK, read_receipts bool, typing_indicator bool)
```

Frente a tu lista: `message_keys` pasa a `key_wraps`; el tipo y `reply_to` van dentro de lo cifrado; `blocks` se llama `user_blocks` porque el código ya usa ese nombre; y añado `user_identities`, `user_reports` y `dm_settings`.

### Permisos

- RLS en todas las tablas. Solo lees mensajes de conversaciones donde eres miembro.
- **Los clientes no escriben directamente** en conversaciones, miembros ni mensajes. Todo pasa por funciones `SECURITY DEFINER` con `search_path` vacío que usan `auth.uid()`: nadie puede escribir en nombre de otro.
- Tu fila de miembro solo la ves tú. La otra persona no sabe si la has silenciado, archivado o rechazado.

| Función | Qué hace |
|---|---|
| `dm_open(user)` | Busca o crea el chat. Mutuos: activo. Si no: solicitud. |
| `dm_send(...)` | Comprueba miembro, dispositivo firmado, bloqueo, estado de la solicitud, tamaño y ritmo |
| `dm_edit`, `dm_delete`, `dm_react` | Solo lo propio y en chats activos |
| `dm_list(before)` | La lista completa en **una** consulta: perfil, último mensaje cifrado y no leídos |
| `dm_messages(id, before)` | Página de 40 mensajes con sus reacciones |
| `dm_mark_read`, `dm_set_prefs` | Leído, silenciar, fijar, archivar |
| `dm_respond(id, accion)` | Aceptar, rechazar o bloquear |

**Solicitudes:** un solo mensaje de texto, sin imágenes, hasta que la otra persona acepte. Si la rechaza, quien escribió no recibe ningún aviso.

### Tiempo real

No uso `postgres_changes`: comprueba los permisos de cada cambio contra cada persona suscrita, en un solo hilo. Con Broadcast privado, un trigger envía cada mensaje solo a los dos miembros.

- `dm:user:<id>`: **una** suscripción por sesión. Sirve para la lista, los no leídos y el chat abierto.
- `dm:chat:<id>`: solo con el chat abierto, para «escribiendo».

Al reconectar se pide una vez lo que falte. Nada de consultas periódicas.

### Push

`private.push_delivery_jobs` admitirá mensajes además de notificaciones. No creo filas en `notifications`, para no llenar Actividad. Un aviso por chat (`group_key = dm:<chat>`), sin aviso si está silenciado.

En Android **es viable mostrar el texto**: ya existe la tarea en segundo plano, que puede leer la clave, descargar el mensaje y descifrarlo. Si algo falla, sale el texto genérico. En iOS se queda genérico, porque necesitaría una extensión nativa aparte.

## 6. Pantallas

Rutas en las dos apps: `/messages` y `/messages/:id`.

- **Acceso**: en la web de escritorio, «Mensajes» en la barra lateral. En móvil, PWA y nativa, un icono junto a la campana. No toco las pestañas de abajo.
- **Lista**: buscador, Chats / Solicitudes, fijados arriba, y archivados al final.
- **Chat**: cabecera, mensajes, barra inferior. En pantallas anchas, lista a la izquierda y chat a la derecha.
- **Detalles**: perfil, silenciar, fijar, archivar, contenido compartido, código de seguridad, bloquear y denunciar.
- **Ajustes > Mensajes**: «visto», «escribiendo», dispositivos y frase de recuperación.
- **Nativa**: lista invertida, barra inferior con `useReanimatedKeyboardAnimation` como en el compositor de comentarios, deslizar a la derecha para responder y mantener pulsado para reacciones.
- **Burbuja de la otra persona**: su acento mezclado con negro si es muy claro o chillón, con contraste mínimo de 4,5:1.

Las claves se crean solas al entrar en la app actualizada. Hasta que alguien entre una vez, **no se le puede escribir**, porque no hay clave con la que cifrar: aparecerá desactivado con una explicación.

## 7. Fases: un cambio

Propongo **adelantar la frase y la aprobación de dispositivos** de la fase 7 al final de la 3. Sin eso no podrías usar la misma cuenta en la web y en el móvil durante la fase 4, y perderías los chats de prueba al borrar datos del navegador.

| Fase | Contenido | Rebuild nativo |
|---|---|---|
| 2 | SQL, `e2ee.js` con tests, `directMessagesService.js` | No |
| 3 | Web: lista, chat, respuestas, reacciones, editar, borrar **+ frase y aprobar dispositivos** | No |
| 4 | Nativa: lo mismo, y medir rendimiento | **Sí** (`expo-crypto`) |
| 5 | Imágenes, tarjetas, «Enviar a» | No |
| 6 | Solicitudes, bloquear, denunciar, preferencias, «visto», «escribiendo», no leídos, push | No |
| 7 | Código de seguridad, avisos, gestión de dispositivos, restablecer identidad, textos legales | No |

El servidor aplica los bloqueos y las solicitudes desde la fase 2; la 6 añade su interfaz.

Tests de la fase 2: cifrar y descifrar, varios dispositivos, clave equivocada, mensaje manipulado o movido de chat, dispositivo sin firma, edición antigua reenviada, frase equivocada y comparación byte a byte con libsodium. Los permisos del SQL se prueban en local con `pglite`, que ya está en el proyecto.
