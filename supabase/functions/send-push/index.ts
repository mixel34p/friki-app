const encoder = new TextEncoder()

function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4))
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

function toBase64Url(value: Uint8Array): string {
  let binary = ''
  for (const byte of value) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function jsonPart(value: unknown): string {
  return toBase64Url(encoder.encode(JSON.stringify(value)))
}

async function createVapidToken(endpoint: string, publicKey: string, privateKey: string, subject: string): Promise<string> {
  const keyBytes = fromBase64Url(publicKey)
  const jwk = {
    kty: 'EC', crv: 'P-256',
    x: toBase64Url(keyBytes.slice(1, 33)),
    y: toBase64Url(keyBytes.slice(33, 65)),
    d: privateKey,
    ext: true,
  }
  const signingKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const header = jsonPart({ typ: 'JWT', alg: 'ES256' })
  const audience = new URL(endpoint).origin
  const claims = jsonPart({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: subject })
  const unsigned = `${header}.${claims}`
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, encoder.encode(unsigned))
  return `${unsigned}.${toBase64Url(new Uint8Array(signature))}`
}

async function encryptPayload(subscription: { p256dh: string; auth: string }, payload: string): Promise<Uint8Array> {
  const subscriberPublicBytes = fromBase64Url(subscription.p256dh)
  const authSecret = fromBase64Url(subscription.auth)
  const subscriberPublicKey = await crypto.subtle.importKey('raw', subscriberPublicBytes, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ephemeralKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const ephemeralPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeralKeys.publicKey))
  const sharedSecret = await crypto.subtle.deriveBits({ name: 'ECDH', public: subscriberPublicKey }, ephemeralKeys.privateKey, 256)

  const sharedKey = await crypto.subtle.importKey('raw', sharedSecret, 'HKDF', false, ['deriveBits'])
  const webPushPrefix = encoder.encode('WebPush: info\0')
  const webPushInfo = new Uint8Array(webPushPrefix.length + subscriberPublicBytes.length + ephemeralPublicBytes.length)
  webPushInfo.set(webPushPrefix)
  webPushInfo.set(subscriberPublicBytes, webPushPrefix.length)
  webPushInfo.set(ephemeralPublicBytes, webPushPrefix.length + subscriberPublicBytes.length)
  const inputKeyingMaterial = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: authSecret, info: webPushInfo }, sharedKey, 256)

  const salt = crypto.getRandomValues(new Uint8Array(16))
  const ikmKey = await crypto.subtle.importKey('raw', inputKeyingMaterial, 'HKDF', false, ['deriveBits'])
  const contentKey = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode('Content-Encoding: aes128gcm\0') }, ikmKey, 128)
  const nonce = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode('Content-Encoding: nonce\0') }, ikmKey, 96)
  const aesKey = await crypto.subtle.importKey('raw', contentKey, { name: 'AES-GCM' }, false, ['encrypt'])
  const plaintext = new Uint8Array(encoder.encode(payload).length + 1)
  plaintext.set(encoder.encode(payload))
  plaintext[plaintext.length - 1] = 2
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, plaintext))

  // RFC 8291 aes128gcm record: salt, record size, key id length, ephemeral key, encrypted payload.
  const body = new Uint8Array(16 + 4 + 1 + ephemeralPublicBytes.length + ciphertext.length)
  body.set(salt, 0)
  new DataView(body.buffer).setUint32(16, 4096, false)
  body[20] = ephemeralPublicBytes.length
  body.set(ephemeralPublicBytes, 21)
  body.set(ciphertext, 21 + ephemeralPublicBytes.length)
  return body
}

function notificationCopy(type: string, actorName: string, resourceTitle?: string | null) {
  const actions: Record<string, string> = {
    follow: 'ha empezado a seguirte',
    like_post: 'le ha gustado tu publicación',
    comment_post: 'ha comentado en tu publicación',
    like_list: 'le ha gustado tu lista',
    comment_list: 'ha comentado en tu lista',
    like_tierlist: 'le ha gustado tu tierlist',
    like_review: 'le ha gustado tu reseña',
    comment_review: 'ha comentado en tu reseña',
    mention_post: 'te ha mencionado en una publicación',
    mention_comment: 'te ha mencionado en un comentario',
    repost_post: 'ha compartido tu publicación',
    repost_review: 'ha compartido tu reseña',
    direct_message: 'te ha enviado un mensaje',
    direct_message_request: 'quiere enviarte mensajes',
    connection_request: 'quiere conectar contigo',
    connection_accepted: 'ha aceptado tu solicitud de conexión',
  }
  const action = actions[type] || 'ha interactuado contigo'
  const context = resourceTitle?.trim()
  return {
    title: actorName || 'Nueva actividad',
    body: context ? `${action} · ${context.slice(0, 72)}` : action,
    action,
  }
}

// ── Agrupar: varias personas sobre lo mismo en 24 h → una sola notificación «Ana, Luis y 3 más …» ──
const PLURAL_ACTIONS: Record<string, string> = {
  like_post: 'han dado me gusta a tu publicación',
  like_list: 'han dado me gusta a tu lista',
  like_tierlist: 'han dado me gusta a tu tierlist',
  like_review: 'han dado me gusta a tu reseña',
  comment_post: 'han comentado en tu publicación',
  comment_list: 'han comentado en tu lista',
  comment_review: 'han comentado en tu reseña',
  repost_post: 'han compartido tu publicación',
  repost_review: 'han compartido tu reseña',
}

type Group = { key: string; total: number; names: string }

async function groupFor(supabaseUrl: string, notification: Record<string, any>): Promise<Group | null> {
  const type = String(notification.type || '')
  if (!PLURAL_ACTIONS[type] || !notification.resource_id || !notification.user_id) return null
  const key = `${type}:${notification.resource_id}`
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!serviceKey) return { key, total: 1, names: '' }
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const query = new URLSearchParams({
      select: 'actor_id,created_at', user_id: `eq.${notification.user_id}`, type: `eq.${type}`,
      resource_id: `eq.${notification.resource_id}`, created_at: `gte.${since}`, order: 'created_at.desc', limit: '100',
    })
    const rows: Array<{ actor_id: string }> = await fetch(`${supabaseUrl}/rest/v1/notifications?${query}`, { headers }).then(r => r.ok ? r.json() : [])
    // Personas distintas, la más reciente primero (la que acaba de provocar este aviso).
    const actors = [...new Set([String(notification.actor_id || ''), ...rows.map(row => String(row.actor_id))].filter(Boolean))]
    if (actors.length <= 1) return { key, total: 1, names: '' }
    const others = actors.slice(0, 2)
    const profiles: Array<{ id: string; display_name?: string; username?: string }> = await fetch(
      `${supabaseUrl}/rest/v1/profiles?select=id,display_name,username&id=in.(${others.join(',')})`, { headers },
    ).then(r => r.ok ? r.json() : [])
    const name = (id: string) => { const p = profiles.find(entry => entry.id === id); return p?.display_name || p?.username || 'Alguien' }
    const first = String(notification.actor_name || '') || name(others[0])
    const names = actors.length === 2 ? `${first} y ${name(others[1])}` : `${first}, ${name(others[1])} y ${actors.length - 2} más`
    return { key, total: actors.length, names }
  } catch (error) {
    console.warn('No se pudo agrupar la notificación', error)
    return { key, total: 1, names: '' }
  }
}

function targetFor(notification: Record<string, unknown>): string {
  const type = String(notification.type || '')
  const resourceId = typeof notification.resource_id === 'string' ? notification.resource_id : ''
  const resourceType = String(notification.resource_type || '')
  if (type === 'follow') {
    const username = typeof notification.actor_username === 'string' ? notification.actor_username : ''
    return username ? `/profile/${encodeURIComponent(username)}` : '/activity'
  }
  if (resourceType === 'conversation') return resourceId ? `/messages/${encodeURIComponent(resourceId)}` : '/messages'
  if (type === 'connection_request' || type === 'connection_accepted') return '/messages'
  if (resourceType === 'post' || type === 'like_post' || type === 'comment_post' || type === 'mention_post') return resourceId ? `/posts/${encodeURIComponent(resourceId)}` : '/activity'
  if (resourceType === 'list' || type === 'like_list' || type === 'comment_list' || type === 'like' || type === 'comment') return resourceId ? `/lists/${encodeURIComponent(resourceId)}` : '/activity'
  if (resourceType === 'tierlist' || type === 'like_tierlist') return resourceId ? `/tierlist/${encodeURIComponent(resourceId)}` : '/activity'
  if (resourceType === 'review' || type === 'like_review' || type === 'comment_review') return resourceId ? `/reviews/${encodeURIComponent(resourceId)}` : '/activity'
  return '/activity'
}

async function sendOne(subscription: { endpoint: string; p256dh: string; auth: string }, payload: string, keys: { publicKey: string; privateKey: string; subject: string }) {
  const token = await createVapidToken(subscription.endpoint, keys.publicKey, keys.privateKey, keys.subject)
  const body = await encryptPayload(subscription, payload)
  return fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${token}, k=${keys.publicKey}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'normal',
    },
    body,
  })
}

// Android no sabe dibujar un GIF en la imagen grande de la notificación (y entonces no la muestra):
// los de GIPHY se cambian por su fotograma fijo en JPG y los demás GIF se quitan.
function stillImage(url: string | null) {
  if (!url) return null
  const giphy = url.match(/giphy\.com\/media\/(?:v1\.[^/]+\/)?([A-Za-z0-9]+)\//)
  if (giphy) return `https://i.giphy.com/media/${giphy[1]}/480w_s.jpg`
  if (/\.gif(\?|$)/i.test(url)) return null
  return url
}

type ExpoDevice = { token: string; platform: string }

// App nativa: Expo Push reenvía a FCM (Android) o APNs (iOS). Máximo 100 mensajes por petición.
// Android recibe un mensaje sin título (headless): la app lo pinta ella misma con avatar, estilo
// conversación, imagen grande y botones (src/notifications/richPush.ts). iOS recibe el aviso normal.
async function sendExpo(devices: ExpoDevice[], copy: { title: string; body: string }, data: Record<string, unknown>, image: string | null, rich: Record<string, unknown> | null, collapseKey?: string) {
  const invalid: string[] = []
  let delivered = 0
  for (let i = 0; i < devices.length; i += 100) {
    const chunk = devices.slice(i, i + 100)
    const messages = chunk.map(device => (rich && device.platform === 'android'
      // _contentAvailable marca el mensaje como «headless»: Expo lo entrega a la tarea en segundo plano de la app.
      ? { to: device.token, data: { ...data, ...rich }, priority: 'high', ttl: 86400, _contentAvailable: true }
      : {
        to: device.token, title: copy.title, body: copy.body, data, sound: null, channelId: 'activity', priority: 'high',
        // iOS: el aviso nuevo del mismo grupo sustituye al anterior.
        ...(collapseKey ? { _collapseId: collapseKey.slice(0, 64) } : {}),
        ...(image ? { richContent: { image } } : {}),
      }))
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' }
    const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN')
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`
    try {
      const response = await fetch('https://exp.host/--/api/v2/push/send', { method: 'POST', headers, body: JSON.stringify(messages) })
      const result = await response.json().catch(() => null)
      const tickets: Array<{ status: string; details?: { error?: string } }> = Array.isArray(result?.data) ? result.data : []
      // Diagnóstico: qué contesta Expo para cada dispositivo (visible en los registros de la función).
      console.log('expo push', JSON.stringify({ status: response.status, tickets: result?.data ?? result, sizes: messages.map(message => JSON.stringify(message).length) }))
      tickets.forEach((ticket, index) => {
        if (ticket.status === 'ok') delivered += 1
        else if (ticket.details?.error === 'DeviceNotRegistered') invalid.push(chunk[index].token)
      })
    } catch (error) {
      console.error('Expo push failed:', error)
    }
  }
  return { delivered, invalid }
}

async function forgetTokens(supabaseUrl: string, tokens: string[]) {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!serviceKey || !tokens.length) return
  await fetch(`${supabaseUrl}/rest/v1/rpc/forget_expo_push_tokens`, {
    method: 'POST',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_tokens: tokens }),
  }).catch(() => {})
}

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  try {
    const { job_id, token } = await request.json()
    if (typeof job_id !== 'string' || typeof token !== 'string' || token.length < 32) {
      return Response.json({ error: 'Invalid delivery job' }, { status: 400 })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    if (!supabaseUrl || !anonKey) return Response.json({ error: 'Supabase configuration is missing' }, { status: 500 })

    const rpcResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/consume_push_delivery_job`, {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_job_id: job_id, p_token: token }),
    })
    if (!rpcResponse.ok) {
      console.error('consume_push_delivery_job falló', rpcResponse.status, await rpcResponse.text().catch(() => ''))
      return Response.json({ error: 'Could not claim delivery job' }, { status: 502 })
    }
    const job = await rpcResponse.json()
    if (!job?.notification) return Response.json({ ok: true, delivered: 0 })
    console.log('job', JSON.stringify({ type: job.notification.type, resource_type: job.notification.resource_type, devices: Array.isArray(job.expo_devices) ? job.expo_devices.length : 'sin expo_devices', image: job.notification.preview_image_url || null }))

    // Mensajes privados: todos los del mismo chat comparten clave, así el aviso nuevo sustituye al anterior.
    const isMessage = job.notification.resource_type === 'conversation'
    const group = isMessage ? { key: `dm:${job.notification.resource_id}`, total: 1, names: '' } : await groupFor(supabaseUrl, job.notification)
    const grouped = group && group.total > 1
    const baseCopy = notificationCopy(job.notification.type, job.notification.actor_name, job.notification.resource_title)
    const copy = grouped ? notificationCopy('', group.names, job.notification.resource_title) : baseCopy
    if (grouped) {
      copy.action = PLURAL_ACTIONS[job.notification.type]
      copy.body = job.notification.resource_title?.trim() ? `${copy.action} · ${job.notification.resource_title.trim().slice(0, 72)}` : copy.action
    }
    const isFollow = job.notification.type === 'follow'
    const payload = JSON.stringify({
      ...copy,
      type: job.notification.type,
      url: targetFor(job.notification),
      // Misma etiqueta = el navegador sustituye la anterior en vez de apilar otra.
      tag: group?.key || job.notification.id,
      // Sustituye al anterior, pero vuelve a sonar.
      renotify: isMessage,
      timestamp: job.notification.created_at,
      icon: job.notification.actor_avatar_url || '/icons/pwa-192.png',
      image: isFollow ? null : job.notification.preview_image_url || null,
    })
    // Nativo primero: no depende de las claves VAPID.
    // expo_devices llega con native_push_rich.sql; sin él, todos los tokens reciben el aviso normal.
    const hasDevices = Array.isArray(job.expo_devices)
    const devices: ExpoDevice[] = hasDevices
      ? job.expo_devices.filter((device: ExpoDevice) => typeof device?.token === 'string').map((device: ExpoDevice) => ({ token: device.token, platform: String(device.platform || 'android') }))
      : (Array.isArray(job.expo_tokens) ? job.expo_tokens : []).filter((token: unknown) => typeof token === 'string').map((token: string) => ({ token, platform: 'unknown' }))
    const expoTokens = devices.map(device => device.token)
    const image = isFollow ? null : stillImage(job.notification.preview_image_url || null)
    const rich = hasDevices ? {
      gs: 1,
      actor_id: job.notification.actor_id || '',
      actor_name: grouped ? group.names : job.notification.actor_name || 'Alguien',
      // La app usa group_key como id de la notificación: la nueva reemplaza a la anterior del mismo grupo.
      group_key: group?.key || '',
      actor_avatar: job.notification.actor_avatar_url || '',
      actor_color: job.notification.actor_theme_color || '',
      action: copy.action,
      resource_title: job.notification.resource_title || '',
      image: image || '',
      created_at: job.notification.created_at || '',
      // Para que la app, si puede, descargue el mensaje y lo descifre en el propio móvil.
      ...(isMessage ? { conversation_id: job.notification.resource_id, message_id: job.notification.id } : {}),
    } : null
    const native = devices.length
      ? await sendExpo(devices, copy, { url: targetFor(job.notification), type: job.notification.type, id: job.notification.id }, image, rich, group?.key)
      : { delivered: 0, invalid: [] as string[] }
    if (native.invalid.length) await forgetTokens(supabaseUrl, native.invalid)

    const keys = {
      publicKey: job.vapid_public_key,
      privateKey: job.vapid_private_key,
      subject: job.vapid_subject,
    }
    const subscriptions = job.subscriptions || []
    if (!subscriptions.length) return Response.json({ ok: true, delivered: native.delivered, attempted: expoTokens.length })
    if (!keys.publicKey || !keys.privateKey || !keys.subject) {
      return Response.json({ error: 'VAPID configuration is missing', native_delivered: native.delivered }, { status: 503 })
    }

    const results = await Promise.all(subscriptions.map(async (subscription: { endpoint: string; p256dh: string; auth: string }) => {
      try {
        const response = await sendOne(subscription, payload, keys)
        return { ok: response.ok, status: response.status }
      } catch {
        return { ok: false, status: 0 }
      }
    }))
    const delivered = results.filter(result => result.ok).length + native.delivered
    return Response.json({ ok: true, delivered, attempted: results.length + expoTokens.length })
  } catch (error) {
    console.error('Push delivery failed:', error)
    return Response.json({ error: 'Push delivery failed' }, { status: 500 })
  }
})
