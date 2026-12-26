import { useEffect, useState } from 'react'
import { X } from 'lucide-react'

// --- Datos de contacto del responsable (edítalos si cambian) ---
const RESPONSIBLE = 'XxAzraelxX'
const PORTFOLIO_URL = 'https://github.com/XxAzraelxX'
const LAST_UPDATED = '26 de diciembre de 2026'

export type LegalDocKind = 'privacy' | 'cookies'

// Evento interno para abrir un documento legal desde cualquier pantalla.
const OPEN_LEGAL_EVENT = 'memoria:legal-doc'

export function openLegalDoc(kind: LegalDocKind) {
  window.dispatchEvent(new CustomEvent<LegalDocKind>(OPEN_LEGAL_EVENT, { detail: kind }))
}

type LegalSection = { heading: string; paragraphs?: string[]; bullets?: string[] }
type LegalDocument = { eyebrow: string; title: string; sections: LegalSection[] }

const PRIVACY_DOC: LegalDocument = {
  eyebrow: 'DOCUMENTO LEGAL',
  title: 'Política de Privacidad',
  sections: [
    {
      heading: '1. Responsable del tratamiento',
      paragraphs: [
        `El responsable del tratamiento de los datos recogidos a través de Álbum Digital es ${RESPONSIBLE}. Para cualquier consulta relacionada con la privacidad puedes escribir a través de su perfil público: ${PORTFOLIO_URL}.`,
      ],
    },
    {
      heading: '2. Datos que tratamos',
      paragraphs: ['Tratamos únicamente los datos necesarios para ofrecer el servicio:'],
      bullets: [
        'Datos de cuenta: nombre, apellidos, correo electrónico y, opcionalmente, una foto de perfil.',
        'Contenido: los álbumes que creas (textos, fotografías y música) y la información necesaria para compartirlos y editarlos en colaboración.',
        'Datos técnicos: identificadores de sesión y, solo con tu consentimiento, métricas de uso agregadas y anónimas.',
      ],
    },
    {
      heading: '3. Para qué usamos los datos',
      bullets: [
        'Prestar el servicio: crear, guardar, visualizar y compartir tus álbumes.',
        'Autenticarte y proteger el acceso a tu cuenta.',
        'Permitir la edición colaborativa en tiempo real con las personas que invites.',
        'Atender tus solicitudes y comunicaciones.',
        'Mejorar el servicio a partir de estadísticas agregadas, solo si lo autorizas.',
      ],
    },
    {
      heading: '4. Base legal',
      paragraphs: [
        'El tratamiento se basa en la ejecución del servicio que solicitas, en tu consentimiento para las cookies opcionales y la analítica, y en el interés legítimo de garantizar la seguridad del servicio.',
      ],
    },
    {
      heading: '5. Almacenamiento y seguridad',
      paragraphs: [
        'Los datos se alojan en Supabase (base de datos y almacenamiento de archivos). Se aplican medidas como el cifrado en tránsito (HTTPS) y reglas de seguridad a nivel de fila (RLS) que limitan el acceso a cada usuario y a las personas con quienes compartes un álbum. Las contraseñas se gestionan de forma cifrada por el proveedor de autenticación y nunca son visibles para el servicio.',
      ],
    },
    {
      heading: '6. Cookies y tecnologías similares',
      paragraphs: [
        'Utilizamos cookies y almacenamiento local del navegador para que el servicio funcione y, con tu permiso, para obtener estadísticas de uso. Puedes consultar el detalle en la Política de Cookies.',
      ],
    },
    {
      heading: '7. Conservación de los datos',
      paragraphs: [
        'Conservamos tus datos mientras mantengas tu cuenta. Si la eliminas, se suprimen los datos asociados, salvo aquellos que debamos conservar por obligaciones legales.',
      ],
    },
    {
      heading: '8. Comunicación a terceros',
      paragraphs: ['No vendemos ni cedemos tus datos con fines publicitarios. Usamos proveedores que hacen posible el servicio:'],
      bullets: [
        'Supabase: alojamiento de la base de datos, los archivos y la autenticación.',
        'Vercel: alojamiento del sitio y analítica agregada.',
        'Google: únicamente si eliges iniciar sesión con tu cuenta de Google.',
      ],
    },
    {
      heading: '9. Tus derechos',
      paragraphs: [
        'Puedes ejercer tus derechos de acceso, rectificación, supresión, oposición, limitación y portabilidad, así como retirar tu consentimiento en cualquier momento. Puedes hacerlo eliminando tu cuenta o contactando con el responsable a través del medio indicado arriba.',
      ],
    },
    {
      heading: '10. Menores de edad',
      paragraphs: [
        'El servicio no está dirigido a menores de la edad mínima legal aplicable sin la autorización de sus padres o tutores.',
      ],
    },
    {
      heading: '11. Cambios en esta política',
      paragraphs: [
        'Podemos actualizar esta política para reflejar mejoras del servicio o cambios legales. Publicaremos siempre la fecha de la última revisión.',
      ],
    },
  ],
}

const COOKIES_DOC: LegalDocument = {
  eyebrow: 'DOCUMENTO LEGAL',
  title: 'Política de Cookies',
  sections: [
    {
      heading: '1. ¿Qué son las cookies y tecnologías similares?',
      paragraphs: [
        'Son pequeños archivos o espacios de almacenamiento del navegador que permiten recordar información entre visitas, como el estado de tu sesión o tus preferencias.',
      ],
    },
    {
      heading: '2. Qué utilizamos',
      bullets: [
        'Esenciales (siempre activas): mantener la sesión iniciada, recordar tu decisión sobre las cookies y guardar una copia local del álbum para que puedas seguir editándolo.',
        'Opcionales (solo con tu consentimiento): estadísticas de uso agregadas para entender cómo se utiliza la aplicación.',
      ],
    },
    {
      heading: '3. Almacenamiento local',
      paragraphs: [
        'Además de cookies, usamos el almacenamiento del propio navegador (localStorage e IndexedDB): guardamos la copia del álbum, tu decisión sobre las cookies y las canciones que subes desde tu dispositivo. Estos datos permanecen en tu dispositivo y no se envían al servidor salvo que formen parte de un álbum que decidas guardar o compartir.',
      ],
    },
    {
      heading: '4. Analítica',
      paragraphs: [
        'Usamos Vercel Web Analytics, una analítica que no emplea cookies ni identifica personalmente a los usuarios (solo métricas agregadas). Este servicio se carga únicamente si aceptas las cookies opcionales.',
      ],
    },
    {
      heading: '5. Cómo gestionar tu elección',
      paragraphs: [
        'Puedes cambiar o retirar tu consentimiento en cualquier momento mediante el enlace «Cookies» del pie de página. También puedes borrar o bloquear cookies y el almacenamiento local desde la configuración de tu navegador, aunque esto puede afectar al funcionamiento del servicio.',
      ],
    },
    {
      heading: '6. Actualizaciones',
      paragraphs: ['Esta política puede actualizarse; publicaremos siempre la fecha de la última revisión.'],
    },
  ],
}

const DOCS: Record<LegalDocKind, LegalDocument> = { privacy: PRIVACY_DOC, cookies: COOKIES_DOC }

// Superposición a pantalla completa que muestra un documento legal. Se monta una
// sola vez y se abre mediante `openLegalDoc`, por lo que funciona en cualquier
// pantalla (login, panel, editor y álbumes compartidos).
export default function LegalDocs() {
  const [kind, setKind] = useState<LegalDocKind | null>(null)

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<LegalDocKind>).detail
      setKind(detail === 'cookies' ? 'cookies' : 'privacy')
    }
    window.addEventListener(OPEN_LEGAL_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_LEGAL_EVENT, onOpen)
  }, [])

  // Permite cerrar con Escape.
  useEffect(() => {
    if (!kind) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setKind(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [kind])

  if (!kind) return null
  const doc = DOCS[kind]

  return (
    <div className="legal-backdrop" role="presentation" onClick={() => setKind(null)}>
      <section
        className="legal-card"
        role="dialog"
        aria-modal="true"
        aria-label={doc.title}
        onClick={event => event.stopPropagation()}
      >
        <header className="legal-head">
          <div>
            <p className="eyebrow">{doc.eyebrow}</p>
            <h2>{doc.title}</h2>
          </div>
          <button type="button" className="icon-button" onClick={() => setKind(null)} aria-label="Cerrar">
            <X size={19} />
          </button>
        </header>

        <p className="legal-updated">Última actualización: {LAST_UPDATED}</p>

        <div className="legal-body">
          {doc.sections.map(section => (
            <div className="legal-section" key={section.heading}>
              <h3>{section.heading}</h3>
              {section.paragraphs?.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
              {section.bullets && (
                <ul>
                  {section.bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}
                </ul>
              )}
            </div>
          ))}
        </div>

        <div className="legal-actions">
          <button type="button" className="outline-button" onClick={() => setKind(null)}>Cerrar</button>
        </div>
      </section>
    </div>
  )
}
