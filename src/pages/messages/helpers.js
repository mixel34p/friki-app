const TEXTS = {
  cannot_send: 'No puedes enviar mensajes a esta persona',
  request_pending: 'Podrás escribir más cuando acepte tu solicitud',
  request_text_only: 'En una solicitud solo se puede enviar texto',
  accept_first: 'Acepta la solicitud para responder',
  rate_limited: 'Vas muy rápido. Espera un momento',
  peer_without_keys: 'Esta persona todavía no ha activado los mensajes',
  identity_changed: 'El código de seguridad de esta persona ha cambiado',
  device_not_approved: 'Este dispositivo ya no tiene acceso a tus mensajes',
  not_found: 'Este chat no existe',
  edit_conflict: 'El mensaje ha cambiado mientras lo editabas',
  bad_phrase: 'La frase no es correcta',
  no_backup: 'No tienes ninguna frase guardada',
  bad_link_code: 'El código no es correcto',
  link_not_found: 'No hay ningún dispositivo esperando con ese código',
  too_many_devices: 'Tienes demasiados dispositivos. Quita alguno antes',
}
export const chatErrorText = error => TEXTS[typeof error === 'string' ? error : error?.code] || 'No se ha podido completar. Comprueba tu conexión'

export const personName = person => person?.display_name || person?.username || 'Cuenta eliminada'

/** Coloca el selector de emojis junto al botón o mensaje, sin salirse de la pantalla. */
export function pickerStyle(rect, alignRight) {
  const width = Math.min(360, window.innerWidth - 16), height = Math.min(430, window.innerHeight - 24)
  const left = Math.max(8, Math.min(alignRight ? rect.right - width : rect.left, window.innerWidth - width - 8))
  const below = rect.bottom + 8 + height < window.innerHeight
  return { position: 'fixed', right: 'auto', bottom: 'auto', left, top: below ? rect.bottom + 8 : Math.max(12, rect.top - height - 8), width, height, zIndex: 10020 }
}
