# BingAPP

*by OmT Finance*

Versión **0.6.1** (se muestra en la pantalla de inicio). Las correcciones y ajustes suben el último número (0.3.1); las novedades, el del medio (0.4.0).

App web instalable (PWA) privada para tus cuadrillas de amigos: planes con fecha, sitio, entradas y fotos, propuestas para votar, chat, avisos y bote de gastos. Todo cifrado en el dispositivo.

## Estilo

- **Como el resto de apps en estilo Apple**: tipografía del sistema (SF Pro), listas agrupadas, tarjetas lisas, barras de material translúcido y el coral de la app como acento. Solo se elige el **modo** (Oscuro, Claro o Automático) en ⋯ → Ajustes → Opciones de visualización; no hay estilo OmT.
- **Icono**: una entrada en línea blanca con tres amigos sobre degradado coral (`icons/icon.svg`, mismas coordenadas en `logo.js`). Pantalla de inicio animada sin botón Entrar (`logo.css`, `enterApp`).
- **Cabecera**: icono y nombre grande de la cuadrilla activa; los puntos de debajo indican en cuál estás cuando hay varias. En iPad y ordenador (desde 0.5.2) la cuadrilla y el menú van en las esquinas de la pantalla, como en TripCTRL, y el contenido llega a 920 px.
- **Barra de abajo** (desde 0.3.3, en iPhone solo usa la mitad del margen inferior del sistema: los nombres quedan a ~17 px del borde, como en Up to 40%) con iconos de línea que se tiñen en la pestaña activa, y botón flotante **+ Nuevo plan / Nueva propuesta** encima, como en TripCTRL.
- **Hojas** (plan, gasto, perfil…): desde 0.5.1 la cabecera con el título y la ✕ queda fija y solo se desplaza el contenido de debajo, así la barra de desplazamiento no pasa por debajo de la cabecera.
- **Menú ⋯** (0.6.0, como UnderCTRL): con cuadrilla, *Invitar a la cuadrilla* suelto, bloques desplegables *Cuadrilla* (icono, añadir otra), *Ajustes* (Mi perfil, Avisos, Opciones de visualización), *Copias* (exportar, importar) y *Ayuda* (instrucciones, información), y *Salir de esta cuadrilla* al final en rojo. Solo un bloque abierto; sin cuadrilla, las 3 opciones sueltas de siempre.
- **Instrucciones de uso** en pantalla propia, con apartados desplegables, como en PayCTRL.

## Funcionamiento

- **Altura de pantalla** (0.3.4): `html` con `height: 100%; min-height: 100lvh`, como el resto de apps. Sin ello, en el iPhone instalada, lo que va pegado abajo (versión del inicio, barra de pestañas) quedaba demasiado alto.

- **Siempre en vertical**: el manifiesto pide `portrait` y la app llama a `screen.orientation.lock('portrait')` (Android con la app instalada). En iPhone una web no puede bloquear el giro: con el móvil en horizontal la app se tapa con el aviso «BingAPP se usa en vertical» (`boot.js`, clase `landscape-phone`).

- **Cuadrillas**: se entra o se crea una con su **nombre y contraseña** (sin clave de registro). Se puede estar en varias: ⋯ → Cuadrilla → Añadir otra cuadrilla, y se pasa de una a otra **deslizando la pantalla** o tocando el nombre de arriba. Cada cuadrilla tiene un **icono** compartido (foto, emoji o la inicial) en `data.info`.
- **Perfil** por cuadrilla: nombre, color y **foto** (cuadrado JPEG de 192 px dentro de los datos cifrados) o emoji; si no hay nada, la **inicial** del nombre.
- **Planes**: tarjeta llamativa del **próximo plan** con cuenta atrás; al tocarla, un **resumen emergente** con fecha, lugar, quién va y «¿Vas?». Debajo, *Esta semana*, *Este mes*, *Más adelante*, *Sin fecha* y *Ya vividos*.
- **Crear o editar** un plan o propuesta es un **asistente paso a paso** (tipo, nombre, cuándo, dónde, notas) que acaba en un **resumen** donde se puede cambiar cada dato.
- **Propuestas**: varias fechas con votos (barra proporcional) y **Confirmar plan** eligiendo la fecha.
- **Detalle del plan**: lugar (enlace de Google/Apple Maps), Voy/Quizá/No voy, **entradas, fotos y PDF** (las fotos se reducen a 2000 px y se cifran; se ven en un **visor emergente con pantalla completa**; desde 0.5.0 los PDF se dibujan con pdf.js 3.11 (`vendor/`, se carga solo al abrir uno) como en PayCTRL, y fotos y PDF admiten **zoom con pellizco**, doble toque y botones − / +), quién lleva qué, gastos y chat del plan.
- **Gastos del plan** (0.4.0): cada gasto dice **quién pagó**; el importe puede ser el **total a repartir** o un **precio por persona** (p. ej. cada entrada: se multiplica por las personas marcadas; 0.4.1, campos `unit: 'each'` y `price`), y, si es un total, cómo se reparte: **a partes iguales** entre quien elijas o **por importes** (cuánto le toca a cada uno, con aviso si no cuadra y botón para repartir lo que falta). Se tocan para **editarlos**, borrarlos o marcarlos como **saldados**. Debajo, *Cuentas del plan* (lo que ha pagado y le toca a cada uno, y quién paga a quién) y **Marcar cuentas como saldadas** (se puede reabrir). Lo saldado deja de contar en el *Bote de la cuadrilla*. Campos: `paidBy`, `split` (`equal`/`exact`), `between`, `shares`, `settled`.
- **Chat** por cuadrilla, con no leídos en la pestaña y en la lista de cuadrillas.

## Avisos push (`api/push.js`)

Como en TaskCTRL: el servidor no conoce los planes ni los mensajes. Los push llegan **vacíos**; el service worker pregunta qué ha pasado (`inbox`), descarga y **descifra en el móvil** lo que toque (con la clave guardada en IndexedDB `bingapp-sw`) y compone el aviso.

- **Planes, propuestas, planes confirmados y mensajes**: al crear algo, la app llama a `notify` y el servidor avisa al resto de dispositivos de la cuadrilla (sin cron).
- **Recordatorios** (`remind.js`, compartido por la app y el service worker): la víspera a las 20:00 y el mismo día 2 h antes (o a las 10:00). La app sube solo las horas (`schedule`); hace falta un **cron externo** cada 5 minutos que abra `https://bingueros-app.vercel.app/api/push?run` (cron-job.org, como TaskCTRL y RandomIt). `GET /api/push` dice la última ejecución (`lastRun`).
- Se activan con la **campana** de arriba (o ⋯ › Ajustes › Avisos); mientras estén apagados, Planes muestra un aviso para activarlos (se puede cerrar). La campana lleva un punto si están apagados.
- En el iPhone solo funcionan con la app añadida a la pantalla de inicio.

## Datos y cifrado

Todo se cifra en el dispositivo (PBKDF2 + AES-256-GCM) con la contraseña de cada cuadrilla antes de subirse a `api/sync`. El servidor (Upstash Redis, claves `bing:`) solo guarda bloques ilegibles: planes y miembros (fusión plan a plan; asistencia y votos por persona), los últimos 3000 mensajes y los adjuntos troceados.

En el dispositivo: `bingapp:groups` (cuadrillas), `bingapp:active` y, por cuadrilla, `bingapp:g:<hash>:data|chat|me|chatSeq|chatRead|queue`. La 0.2 se migra sola.

## Puesta en marcha

1. Proyecto de Vercel importado del repositorio (sin compilación) y **Upstash Redis** conectado en Storage; tras conectarlo, volver a desplegar. `GET /api/sync` y `/api/push` deben decir `"configured": true`.
2. Cron externo para los recordatorios (ver arriba).

## Seguridad

- **CSP y cabeceras** en `vercel.json`: solo código propio, conexiones solo a su servidor, sin marcos (los PDF se dibujan en lienzos) y sin poder incrustar la app en otras webs.
- **Contraseñas incorrectas** (`api/_guard.js`, común a `sync` y `push`): 10 cada 15 minutos por cuadrilla y conexión (IP, guardada solo como hash). Que entre otro miembro no borra los fallos. Con 200 fallos en una hora entre todas las conexiones se frena solo a las desconocidas: las que ya entraron bien en los últimos 30 días siguen pasando.
- **Crear cuadrillas**: contraseña de al menos 10 caracteres (solo al crear), 10 altas por IP y hora y 40 intentos con nombres que ya existen.
- **Adjuntos**: 200 y 150 MB (ya cifrados) por cuadrilla; los subidos antes de la 0.6.1 no suman. Solo se abren JPEG y PDF. Al salir de una cuadrilla se borran del dispositivo.
- **Avisos**: solo se envía a los servicios de Google, Apple, Mozilla y Microsoft, sin seguir redirecciones; 20 dispositivos nuevos por IP y hora y 60 avisos por cuadrilla y minuto. `?run` no hace nada si la última pasada empezó hace menos de un minuto.
- `GET /api/sync` y `/api/push` solo dicen si está configurado y la última pasada de recordatorios.

## Desarrollo

Sitio estático sin dependencias. Al cambiar archivos, sube `APP_VERSION` en `app.js`, la versión de este README y `CACHE` en `sw.js`.
