# Inmersia · visor comercial

La producción sigue en el PANEL 3D local. El Worker solo entrega los recorridos; no ejecuta Blender, no aloja el panel ni recibe credenciales S3.

## Primer despliegue (Cloudflare Workers & Pages)
- Crear Worker `panel-3d`, importar GitHub `elmaslacra/PANEL-3D`, rama `main`.
- Directorio raíz: raíz del repositorio.
- Build command: `node scripts/build-public.mjs`.
- Deploy command: `npx wrangler deploy`.
- El archivo `wrangler.jsonc` enlaza el R2 `panel-3d` con el nombre `PROJECTS` y solicita el dominio personalizado `inmersia.dev`. El dominio debe estar activo en la misma cuenta. No habilitar el acceso público de R2.
- Autorizar únicamente PANEL-3D en la aplicación GitHub.
- Comprobar `https://inmersia.dev/health`, y publicar un proyecto real de prueba desde el panel. El estado health confirma el binding, no valida una entrega.

## Uso
Desde Publicar recorrido elige nombre personalizado o enlace aleatorio no listado. Para actualizar, carga el modelo y elige una publicación existente de forma explícita. Publicaciones muestra el espacio de versiones (GLB y texturas, no incluye los manifiestos pequeños), copiar, abrir, desactivar/reactivar y restaurar. Eliminar requiere escribir el nombre; reserva el enlace y borra sus versiones. Un enlace no listado no equivale a contraseña. Las publicaciones anteriores sin registro de enlace siguen siendo accesibles localmente; no se migran automáticamente.

## Pruebas
`node tests/r2-test.mjs`
`node tests/publications-test.mjs`
`node tests/server-test.mjs`
