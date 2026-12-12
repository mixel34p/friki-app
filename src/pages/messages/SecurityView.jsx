import { useEffect, useState } from 'react'
import { useMessages } from '../../context/messagesStore'
import { useToast } from '../../components/Toast'
import { Icon, Loader } from './parts'
import { chatErrorText, personName } from './helpers'

/** Código de seguridad de un chat: en cifras y en QR, y la marca de verificado. */
export default function SecurityView({ chat, onChat }) {
  const { service } = useMessages()
  const { toast } = useToast()
  const { peer } = chat
  const [code, setCode] = useState(null)
  const [image, setImage] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true
    service.getSecurityCode(peer.id).then(async value => {
      if (!active) return
      setCode(value)
      const { default: QRCode } = await import('qrcode')
      const url = await QRCode.toDataURL(value.qr, { margin: 1, width: 360, color: { dark: '#0a0a0c', light: '#ffffff' } })
      if (active) setImage(url)
    }).catch(reason => { if (active) setError(chatErrorText(reason)) })
    return () => { active = false }
  }, [service, peer.id])

  const mark = async verified => {
    try {
      await service.setVerified(peer.id, verified ? code.digits : null)
      setCode(current => ({ ...current, verified }))
      onChat(await service.getChat(chat.id))
    } catch (reason) { toast({ title: chatErrorText(reason), type: 'error' }) }
  }

  if (error) return <p className="dm-error" role="alert">{error}</p>
  if (!code) return <Loader label="Calculando el código" />
  return <div className="dm-keys-view dm-security">
    <p>Compara este código con el de {personName(peer)}, en persona o en una llamada. Si es el mismo, nadie se ha colado en vuestro chat.</p>
    {image && <img src={image} alt="Código de seguridad en QR" />}
    <code>{code.digits.map((group, index) => <span key={index}>{group}</span>)}</code>
    {code.verified ? <>
      <p className="dm-verified"><Icon name="check" size={18} />Lo has verificado en este dispositivo. Si cambia, te avisaremos.</p>
      <button type="button" className="dm-button" onClick={() => mark(false)}>Quitar la marca</button>
    </> : <button type="button" className="dm-button is-primary" onClick={() => mark(true)}>Es el mismo</button>}
  </div>
}
