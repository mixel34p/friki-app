import { createContext, useContext } from 'react'

// Aparte del proveedor para que la recarga en caliente no cree un contexto distinto.
export const MessagesContext = createContext(null)
export const useMessages = () => useContext(MessagesContext)
