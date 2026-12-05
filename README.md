# BingAPP

*by OmT Finance*

Versión **0.1.0** (se muestra en la pantalla de inicio). Las correcciones y ajustes suben el último número (0.1.1); las novedades, el del medio (0.2.0).

App web instalable (PWA) privada para una cuadrilla de amigos: los planes con fecha, sitio, entradas, propuestas, gastos y chat, todo cifrado en el dispositivo.


## Estilo

- **Estilo Apple por defecto**: fondo liso negro o gris claro, listas agrupadas con separadores, interruptores y botones de iOS, barra de material translúcido, colores del sistema y cifras en SF Pro Rounded (`html[data-ui="apple"]`, bloque al final de `styles.css`). El **estilo OmT** (opcional, en ⋯ → Opciones de visualización, `display.ui`, también en `boot.js` antes de pintar) cambia a fondos de color: **Atardecer**, **Noche**, **Menta** y **Glaciar**.
- **Icono nuevo**: un ticket blanco con tres amigos sobre un degradado coral → naranja (`icons/icon.svg`; PNG con `qlmanage -t -s 512` + `sips`, el maskable con el dibujo al 80 %).

## Funcionamiento

- Al abrir, la cuadrilla se **crea o se entra** con nombre y contraseña compartidos. Crearla pide la clave de registro de las apps OmT.
- Al entrar, cada uno elige quién es: nombre, emoji y color.
- **Pestañas**:
  - **Planes**: resumen con la cuenta atrás al próximo plan y la lista por *Esta semana*, *Este mes*, *Más adelante* y *Sin fecha*. Los pasados quedan en *Ya vividos*.
  - **Propuestas**: opciones de fecha votables tipo Doodle, con *Me apunto* y *Convertir en plan*.
  - **Chat**: general y un hilo por plan, con contador de no leídos.
  - **Cuadrilla**: miembros y bote de gastos, con quién debe a quién.
- **Detalle de plan**:
  - Fecha, hora y lugar. El lugar se pega desde Google Maps o Apple Maps, y el enlace se guarda junto a él.
  - Notas y asistencia *Voy* / *Quizá* / *No voy*, con la lista de *Faltan por responder*.
  - Entradas adjuntas (PDF o imagen, máximo 4 MB, cifradas).
  - *Quién lleva qué* y gastos.
  - Añadir al calendario (`.ics`) y compartir.
- **Menú ⋯**: Mi perfil, Cuadrilla / invitar, Opciones de visualización, Exportar e Importar copia, Cerrar sesión.

## Datos y cifrado

Todo se cifra en el dispositivo (PBKDF2 + AES-256-GCM) con la contraseña de la cuadrilla antes de subirse a `api/sync`. El servidor (Upstash Redis, claves `bing:`) solo guarda bloques ilegibles:

- **Planes**: se fusionan plan a plan, y la asistencia y los votos se fusionan por persona.
- **Chat**: los últimos 3000 mensajes.
- **Adjuntos**: troceados y cifrados.

La caché local vive en `localStorage` con la clave `bingapp:v1`.

## Puesta en marcha

1. Importa el repositorio en [Vercel](https://vercel.com/new) con el preset **Other** (sin comando de compilación).
2. En el proyecto de Vercel → **Storage**, conecta la base de datos **Upstash Redis** (puede ser la misma de las otras apps OmT: aquí todas las claves empiezan por `bing:`). Vuelve a desplegar.
3. Comprueba abriendo `https://<tu-app>.vercel.app/api/sync`: debe decir `"configured": true`. Tras conectar la base hay que volver a desplegar (Deployments → ⋯ → Redeploy).
4. Opcional: añade la variable `SIGNUP_CODE` para que crear una cuadrilla pida ese código.

## Seguridad

- **Política de seguridad (CSP) y cabeceras** en `vercel.json`, como en las demás apps de OmT: solo se ejecuta código de la propia app (nada en línea), solo se conecta a su propio servidor, no se puede incrustar en otra web (`frame-ancestors 'none'`), `nosniff`, `no-referrer` y sin permiso de cámara, micrófono ni ubicación.

## Analítica

Vercel Web Analytics (se activa en la pestaña Analytics del proyecto de Vercel, sin cookies). La app es una sola página, así que cada función se cuenta como una página virtual con `track()` en `app.js`. Solo se envía el nombre de la función, nunca datos de la app, y `beforeSend` (en `index.html`) quita de la dirección lo que va tras `?` o `#`.

## Desarrollo

Sitio estático sin dependencias ni paso de compilación:

```bash
python3 -m http.server 8000
```

Al cambiar archivos, sube `APP_VERSION` en `app.js`, la línea de versión de este README y la versión de `CACHE` en `sw.js`.

## Ideas para próximas versiones

- **Avisos push**: nuevo plan, mensajes y recordatorio la víspera.
- **Álbum de fotos** por plan.
- **Encuestas rápidas** en el chat.
