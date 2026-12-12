// Vista previa de la web en «modo PWA instalada» dentro de un navegador normal.
// No toca el código: solo para comparar la app nativa con la PWA.
//  - En el CSS, (display-mode: standalone|fullscreen) pasa a cumplirse siempre.
//  - En JS, matchMedia('(display-mode: …)') devuelve matches: true.
import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config.js'

const forceStandalone = {
  name: 'force-standalone-pwa',
  enforce: 'pre',
  transform(code, id) {
    if (!/\.css($|\?)/.test(id)) return null
    return code.replace(/display-mode\s*:\s*(standalone|fullscreen)/g, 'min-width: 0px')
  },
  transformIndexHtml() {
    return [{
      tag: 'script',
      injectTo: 'head-prepend',
      children: `(() => {
  const original = window.matchMedia.bind(window);
  window.matchMedia = query => {
    if (/display-mode\\s*:\\s*(standalone|fullscreen)/.test(query)) {
      const noop = () => {};
      return { matches: true, media: query, onchange: null, addListener: noop, removeListener: noop,
        addEventListener: noop, removeEventListener: noop, dispatchEvent: () => false };
    }
    return original(query);
  };
  try { Object.defineProperty(navigator, 'standalone', { get: () => true }) } catch {}
})();`,
    }]
  },
}

export default mergeConfig(base, defineConfig({
  plugins: [forceStandalone],
  server: { host: '127.0.0.1', port: 5199, strictPort: true },
}))
