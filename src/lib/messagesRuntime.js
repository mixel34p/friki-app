// Servicio de mensajes en marcha, para el código que no es un componente («Enviar a»).
// ARCHIVO COMPARTIDO: idéntico en src/lib/ y native/src/lib/. Lo rellena MessagesContext.
let current = { service: null, status: 'idle' }
export const setMessagesRuntime = value => { current = value }
export const getMessagesRuntime = () => current

/** Chat que se está viendo: sus avisos no hacen falta. */
let openConversation = null
export const setOpenConversation = id => { openConversation = id }
export const getOpenConversation = () => openConversation
