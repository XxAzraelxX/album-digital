<div align="center">

# 📖 Álbum Digital

### Dale vida a tus recuerdos, una página a la vez.

Crea, personaliza y comparte álbumes interactivos con fotografías, dedicatorias y música.<br>
Una experiencia que combina la esencia de un álbum físico con las posibilidades de la web.

[![Ver demo](https://img.shields.io/badge/Ver_demo-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://album-digital-preview.vercel.app/)

![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?style=flat-square&logo=supabase&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)
![Cloudflare Turnstile](https://img.shields.io/badge/Turnstile-F38020?style=flat-square&logo=cloudflare&logoColor=white)

[Explorar funcionalidades](#-funcionalidades) · [Instalación](#-instalación-y-desarrollo) · [Configuración](#-configuración-de-supabase) · [Arquitectura](#-arquitectura)

</div>

---

## ✨ Sobre el proyecto

**Álbum Digital** es una aplicación web diseñada para transformar fotografías, historias y momentos especiales en álbumes digitales interactivos. Su interfaz recrea la experiencia de abrir un libro y recorrer sus páginas, con un editor que permite personalizar cada detalle.

Los usuarios pueden gestionar su propia colección, recuperar sus recuerdos desde distintos dispositivos y compartirlos mediante enlaces de lectura o edición. La aplicación también admite un modo local cuando no está configurada la conexión a Supabase.

## 🚀 Funcionalidades

| Experiencia de usuario | Personalización y gestión |
| :--- | :--- |
| 📖 Apertura visual y navegación por pliegos | 🎨 Portadas, textos, tipografías y colores |
| 🖼️ Fotografías ampliables con descripciones | 🎵 Música por rangos de páginas |
| 🔗 Enlaces de lectura y edición | 👥 Colaboración en tiempo real |
| 🔐 Autenticación por correo o Google | ☁️ Guardado automático en la nube |
| 📱 Controles adaptados a pantallas táctiles | 📦 Importación y exportación JSON |

<details open>
<summary><b>🔐 Cuenta y perfil</b></summary>

- Registro e inicio de sesión mediante correo electrónico y contraseña o Google OAuth.
- Contraseña de al menos 8 caracteres, con una mayúscula, una minúscula, un número y un símbolo.
- Recuperación de contraseña por correo y pantalla para establecer una nueva.
- Perfil editable con nombre, apellidos y fotografía.
- Distinción automática entre crear una contraseña propia (por ejemplo, para cuentas de Google que aún no tienen una) y cambiar una contraseña existente.
- Protección opcional contra bots mediante Cloudflare Turnstile.

</details>

<details open>
<summary><b>📚 Panel «Mis álbumes»</b></summary>

- Colección de álbumes en tarjetas con portada, título y fecha de última edición.
- Creación, apertura y eliminación con confirmación.
- Acceso a las opciones de compartir desde cada tarjeta.
- Botón de compartir siempre visible en dispositivos táctiles y visible al pasar el cursor en escritorio.

</details>

<details open>
<summary><b>🎨 Editor y visor interactivo</b></summary>

- Portada personalizada con imagen, título y subtítulo.
- Páginas de dedicatoria y de fotografías, con título, subtítulo, subtítulo intermedio y hasta cuatro imágenes por página.
- Fotografías ampliables con pie de foto y descripción detallada, situada a la izquierda o a la derecha según la página.
- Música asignable por rangos de páginas, desde archivos locales o URL externas.
- Tamaños de texto independientes para escritorio y móvil, tanto en la portada como en las páginas.
- Colores independientes para portada e interior, incluidos títulos, subtítulos y descripciones.
- Navegación entre pliegos mediante botones y flechas, con apertura visual de la portada.
- Importación y exportación del álbum completo en formato JSON.

</details>

<details>
<summary><b>🔗 Compartición y colaboración</b></summary>

| Permiso            | Requiere cuenta | Capacidades |
| :---               |      :---:      | :---        |
| **Solo ver**       |        No       | Visualizar el álbum mediante su enlace. |
| **Puede editar**   |        Sí       | Leer, editar y subir archivos a la carpeta del álbum como colaborador. |

- Generación de enlaces con token y permiso.
- Envío por WhatsApp, correo electrónico o copia al portapapeles.
- Visualización del enlace más reciente de cada permiso, con estado de revocación.
- Revocación inmediata del enlace e inhabilitación de su reenvío desde el diálogo.
- Creación de nuevos enlaces tras una revocación.

Formato de enlace:

```text
/?album=<id>&share=<token>
```

El token identifica el álbum compartido y el parámetro `album` es informativo. Este diseño funciona sin reglas adicionales de reescritura de rutas para estos enlaces.

</details>

<details>
<summary><b>👥 Edición colaborativa en tiempo real</b></summary>

- Varias personas con permiso de edición pueden trabajar en el mismo álbum a la vez sin pisarse: los cambios se combinan página a página, texto a texto, en lugar de sobrescribir todo el documento.
- Cada álbum se sincroniza por un canal privado de Supabase Realtime (`album:<id>`), autorizado mediante políticas RLS sobre `realtime.messages`.
- La barra superior muestra el estado de la conexión y los avatares de quienes están editando en ese momento (presencia).
- Cada colaborador tiene un color propio, derivado de su cuenta. Cuando alguien enfoca un campo del editor, los demás ven ese campo resaltado con su color y una etiqueta con su nombre, como en Drive.
- El álbum se guarda de forma híbrida: el documento `content` (JSONB) sigue siendo la fuente para el panel y la compatibilidad, y `yjs_state` conserva la instantánea CRDT que permite la fusión de ediciones.

</details>

<details>
<summary><b>☁️ Sincronización, multimedia y modo local</b></summary>

- Autoguardado con un breve retardo en el documento JSONB del álbum.
- Optimización de imágenes y creación de miniaturas antes de subirlas a Storage.
- Audio local en IndexedDB para reproducción inmediata; con sesión iniciada, también se sube a Storage y el álbum conserva su referencia.
- Modo local sin autenticación cuando no se configura Supabase, con progreso guardado en el navegador.

</details>

## 🛠️ Stack tecnológico

| Tecnología                 | Responsabilidad |
| :---                       | :---           |
| **React 18**               | Interfaz y componentes interactivos. |
| **TypeScript**             | Tipado estático y contratos de datos. |
| **Vite 6**                 | Servidor de desarrollo y compilación. |
| **Lucide React**           | Sistema de iconografía. |
| **Yjs**                    | Documento CRDT y edición colaborativa en tiempo real. |
| **Supabase**               | PostgreSQL, Auth, Storage, Realtime, RLS y funciones RPC. |
| **IndexedDB**              | Almacenamiento local de audio. |
| **Cloudflare Turnstile**   | Protección opcional contra solicitudes automatizadas. |
| **Vercel**                 | Alojamiento y despliegue de la aplicación web. |

La navegación se gestiona mediante estado y parámetros de consulta, sin una librería de enrutamiento.

## 💻 Instalación y desarrollo

### Requisitos

- Node.js **20.19** o superior.
- npm.
- Una cuenta en Supabase (solo si se utilizará el modo nube).

### 1. Instalar dependencias

Clona o descarga este repositorio, abre una terminal en su directorio raíz y ejecuta:

```bash
npm install
```

### 2. Configurar el entorno (opcional)

Crea un archivo `.env.local` en la raíz del proyecto. Si no configuras Supabase, podrás utilizar el modo local.

```dotenv
VITE_SUPABASE_URL=https://TU_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=TU_CLAVE_PUBLICA
VITE_SUPABASE_MEDIA_BUCKET=album-media
VITE_TURNSTILE_SITE_KEY=
```

| Variable                     | Requerida  | Descripción |
| :---                         | :---:      | :---        |
| `VITE_SUPABASE_URL`          | Nube       | URL del proyecto Supabase. |
| `VITE_SUPABASE_ANON_KEY`     | Nube       | Clave pública `anon` del proyecto. |
| `VITE_SUPABASE_MEDIA_BUCKET` | No         | Bucket multimedia; por defecto, `album-media`. |
| `VITE_TURNSTILE_SITE_KEY`    | No         | Clave pública del widget Turnstile. |

> [!IMPORTANT]
> Las variables con el prefijo `VITE_` se exponen al navegador. Nunca incluyas secretos OAuth, claves `service_role` ni la Secret Key de Turnstile en ellas. Mantén `.env.local` fuera del repositorio.

### 3. Iniciar el servidor de desarrollo

```bash
npm run dev
```

Abre [http://localhost:5173](http://localhost:5173), o la dirección que indique Vite.

### 4. Compilar y previsualizar

```bash
npm run build
npm run preview
```

El comando de compilación verifica los tipos con `tsc -b` y genera la aplicación estática en `dist/`.

## 🗄️ Configuración de Supabase

1. Crea un proyecto en [Supabase](https://supabase.com/dashboard).
2. Abre el SQL Editor y aplica las migraciones de `supabase/migrations/` en el siguiente orden.

| Orden | Migración               | Propósito |
| :---: | :---                    | :---      |
| 01    | `init_album_cloud.sql`  | Tabla de álbumes, trigger de actualización, bucket multimedia y políticas iniciales. |
| 02    | `multiuser_auth.sql`    | Perfiles, propiedad de álbumes, RLS por usuario y buckets de multimedia y avatares. |
| 03    | `finalize_multiuser.sql`| Retirada de políticas heredadas y obligatoriedad de propietario. |
| 04    | `album_sharing.sql`     | Enlaces, colaboradores, políticas RLS, permisos de Storage y RPC de compartición. |
| 05    | `account_password.sql`  | Función para consultar si la cuenta tiene contraseña propia. |
| 06    | `realtime_albums.sql`   | Columna `yjs_state` y políticas de Realtime para el canal privado de cada álbum. |

Las migraciones están diseñadas para ejecutarse de forma idempotente según la documentación original. Revisa los scripts y respalda los datos antes de volver a aplicarlas sobre una base existente.

> [!IMPORTANT]
> La migración `realtime_albums.sql` habilita el canal privado de edición colaborativa. Tras aplicarla, desactiva **Project Settings → Realtime → Allow public access** para que el canal privado exija las políticas RLS creadas sobre `realtime.messages`. Si aún no la has aplicado, el editor sigue funcionando en la nube: el contenido se guarda igualmente y solo se omite la instantánea CRDT y la sincronización en tiempo real.

### Autenticación y redirecciones

- En **Authentication → Sign In / Providers**, habilita Email y, opcionalmente, Google.
- Para Google OAuth, crea las credenciales de aplicación web en Google Cloud y configura su Client ID y Client Secret en el proveedor Google de Supabase.
- En Google Cloud, utiliza como URI de redirección la URL de callback que muestra Supabase.
- En **Authentication → URL Configuration**, define la URL de producción en Site URL y autoriza las URL de desarrollo, producción y las rutas de retorno que utilice la aplicación, incluida la recuperación de contraseña.
- Para habilitar la confirmación de correo en una aplicación pública, configura un servicio SMTP adecuado.

### Cloudflare Turnstile (opcional)

1. Crea un widget en Cloudflare Turnstile y registra los hostnames autorizados.
2. En Supabase, entra a **Authentication → Attack Protection**, activa la protección CAPTCHA, selecciona Turnstile y guarda la **Secret Key**.
3. Configura exclusivamente la **Site Key** como `VITE_TURNSTILE_SITE_KEY` en el entorno local y de despliegue.
4. Comprueba que los formularios de autenticación generan y envían el token requerido antes de habilitar la protección en producción.

## 🧩 Arquitectura

La aplicación se ejecuta como una SPA en Vercel. Supabase gestiona identidad, datos, almacenamiento multimedia y la sincronización en tiempo real; IndexedDB permite conservar audio local.

```mermaid
flowchart TD
    U["Usuario"] --> A["React · TypeScript · Vite"]
    A --> B["Supabase Auth"]
    B --> G["Google OAuth"]
    A --> C["PostgreSQL · RLS · RPC"]
    A --> D["Supabase Storage"]
    A --> R["Supabase Realtime · canal Yjs"]
    A --> E["IndexedDB / modo local"]
    T["Cloudflare Turnstile"] -. "CAPTCHA opcional" .-> A
```

### Edición colaborativa

Cada álbum abierto en modo edición se representa como un documento **Yjs** (CRDT) y se sincroniza con los demás clientes por un canal privado de Supabase Realtime llamado `album:<id>`. El módulo `src/collab/` concentra esta lógica:

| Archivo                 | Responsabilidad |
| :---                    | :---            |
| `albumDoc.ts`           | Traduce entre el objeto `AlbumData` y el documento Yjs, y serializa la instantánea en base64. |
| `realtimeProvider.ts`   | Protocolo de sincronización (petición/respuesta de estado y actualizaciones incrementales) y transporte sobre Supabase Realtime, incluida la presencia y el campo en edición. |
| `useAlbumDoc.ts`        | Hook que conecta el editor con el documento y expone el álbum, el estado de la conexión y los colaboradores conectados. |
| `CollaboratorsBar.tsx`  | Indicador de conexión y avatares de las personas que están editando. |
| `peerColor.ts`          | Color estable por colaborador (derivado de su cuenta) para avatares y resaltados. |

El editor sigue trabajando con objetos `AlbumData` planos; el hook reconcilia de forma incremental esos objetos con el documento, de modo que cada cambio produce operaciones pequeñas que Yjs puede fusionar sin conflictos.

### Modelo de datos

| Recurso                       | Descripción |
| :---                          | :---        |
| `public.albums`               | Identificador, slug, propietario (`user_id`), título, portada, documento `content` (JSONB), instantánea CRDT `yjs_state` (texto en base64) y marcas de tiempo. |
| `public.profiles`             | Nombre, apellidos y avatar de cada cuenta. |
| `public.album_shares`         | Tokens de compartición, álbum, permiso, vencimiento y estado de revocación. |
| `public.album_collaborators`  | Usuarios que han canjeado un enlace de edición. |
| `album-media`                 | Bucket de archivos multimedia; lectura pública y escritura del propietario y colaboradores. |
| `avatars`                     | Bucket de fotografías de perfil. |

Las operaciones sensibles se apoyan en políticas RLS y funciones `SECURITY DEFINER`:

- `album_share_create`
- `album_share_read`
- `album_share_redeem`
- `account_has_password`

> [!NOTE]
> El bucket multimedia tiene lectura pública según la configuración descrita: los permisos del álbum no garantizan por sí solos que una URL de imagen o audio sea privada. Para contenido confidencial, revisa el acceso a Storage y considera un bucket privado con URL firmadas.

### Estructura del repositorio

```text
src/
├── Root.tsx                 # Selección de pantalla y enlaces compartidos
├── AuthProvider.tsx         # Sesión y estado de recuperación
├── AuthScreen.tsx           # Registro, acceso y recuperación
├── ResetPasswordScreen.tsx  # Restablecimiento de contraseña
├── App.tsx                  # Panel principal y editor
├── AlbumsDashboard.tsx      # Gestión de la colección
├── AlbumView.tsx            # Visor, editor y modo de lectura
├── ShareDialog.tsx          # Gestión de enlaces
├── ProfilePanel.tsx         # Perfil, avatar y contraseña
├── TopBar.tsx               # Barra superior
├── supabase.ts              # Configuración del cliente de Supabase
├── cloudAlbum.ts            # Álbumes y enlaces en la nube
├── profile.ts               # Datos de perfil y avatar
├── mediaStore.ts            # Audio local en IndexedDB
├── imageOptimize.ts         # Optimización y miniaturas
├── password.ts              # Reglas de contraseña
├── seed.ts                  # Álbum inicial vacío
├── collab/                  # Edición colaborativa (Yjs + Supabase Realtime)
│   ├── albumDoc.ts          # Traducción AlbumData ↔ documento Yjs
│   ├── realtimeProvider.ts  # Protocolo de sincronización y presencia
│   ├── useAlbumDoc.ts       # Hook del documento colaborativo
│   ├── peerColor.ts         # Color estable por colaborador
│   └── CollaboratorsBar.tsx # Estado de conexión y avatares
├── types.ts                 # Tipos de datos
└── styles.css               # Estilos
supabase/
└── migrations/              # Esquema, políticas y funciones
vercel.json                  # Configuración de despliegue
```

## ▲ Despliegue en Vercel

1. Importa el repositorio desde [Vercel](https://vercel.com/new).
2. Selecciona **Vite** como framework.
3. Verifica la configuración definida en `vercel.json`:

| Parámetro | Valor |
| :--- | :--- |
| Framework | Vite |
| Build command | `npm run build` |
| Output directory | `dist` |

4. Añade las variables en **Project Settings → Environment Variables**.
5. Despliega y comprueba las URL autorizadas de Supabase y los hostnames de Turnstile, si está habilitado.
6. Si modificas las variables de entorno, realiza un nuevo despliegue.

## 📌 Limitaciones conocidas

- **Edición simultánea:** resuelta con un documento CRDT (Yjs) sobre un canal privado de Supabase Realtime. Los cambios concurrentes en campos distintos se combinan; si dos personas modifican exactamente el mismo campo a la vez, se aplica una de las dos versiones de forma determinista y ambos clientes convergen al mismo resultado.
- **Edición sin conexión:** la fusión en tiempo real depende del canal de Realtime. Sin conexión no hay colaboración en vivo; los cambios siguen guardándose en la copia local del navegador.
- **Reproducción de música:** los navegadores pueden requerir una interacción previa para iniciar el audio.
- **Recursos externos:** las URL de fotos y música deben ser accesibles directamente desde el navegador; ciertos sitios bloquean su uso externo.
- **Revocación de enlaces:** los enlaces revocados no se reactivan; es necesario generar uno nuevo. La revocación del enlace no debe confundirse con la gestión individual del acceso de colaboradores que ya lo canjearon.
- **Privacidad multimedia:** el bucket público permite acceso directo a archivos cuya URL se conoce.

## ⚙️ Personalización

- **Contenido inicial:** `src/seed.ts`.
- **Integración con la nube:** `src/supabase.ts` y `src/cloudAlbum.ts`.
- **Interfaz:** componentes dentro de `src/`.
- **Apariencia:** `src/styles.css`.

## 🤝 Contribuciones

Las sugerencias, reportes de errores y propuestas de mejora son bienvenidas a través de Issues y Pull Requests del repositorio.

---

<div align="center">

**Desarrollado por Juan David Cifuentes**

[Explorar la aplicación](https://album-digital-preview.vercel.app/)

*Cada recuerdo merece su propia página.*

</div>

