import { openCookiePreferences } from './CookieConsent'
import { openLegalDoc } from './LegalDocs'

// Pie de página con el aviso de derechos y el crédito de desarrollo.
// Se muestra en las vistas de la app con sesión (panel de álbumes y editor),
// no en las pantallas de acceso ni en los álbumes compartidos en solo lectura.
export default function AppFooter() {
  const year = new Date().getFullYear()
  return (
    <footer className="app-footer">
      <p>
        © {year} Álbum Digital. Todos los derechos reservados
        <span className="app-footer-sep" aria-hidden="true">|</span>
        Desarrollado por <a href="https://github.com/XxAzraelxX" target="_blank" rel="noreferrer">XxAzraelxX</a>
        <span className="app-footer-sep" aria-hidden="true">|</span>
        <button type="button" className="footer-link" onClick={() => openLegalDoc('privacy')}>Privacidad</button>
        <span className="app-footer-sep" aria-hidden="true">|</span>
        <button type="button" className="footer-link" onClick={openCookiePreferences}>Cookies</button>
      </p>
    </footer>
  )
}
