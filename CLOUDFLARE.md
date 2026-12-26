# Cloudflare R2

Crea un bucket privado `panel-3d` y un token R2 con permiso Object Read & Write limitado a dicho bucket. No habilites acceso público.

En Windows ejecuta `CONFIGURAR-CLOUDFLARE.cmd`, rellena los cuatro valores en el Bloc de notas y guarda. El archivo queda fuera de GitHub, en `%USERPROFILE%\.panel-3d-r2.env`. No lo envíes por correo/chat. Si una clave se expone, revócala y genera otra. Conserva el endpoint exacto que muestra Cloudflare (incluido el sufijo de jurisdicción si corresponde).

Reinicia con `INICIAR-PANEL.cmd`. El panel comprueba la conexión al abrir. Si se configura R2 y falla, no publica silenciosamente en local.

Al publicar, los GLB visual y de colisión, las texturas y el manifiesto con la configuración y el logo se guardan bajo `projects/<id>/`. El manifiesto se escribe después de los archivos. El servidor local elimina las copias temporales de publicación tras el éxito, no los originales ni las entregas locales antiguas. Los trabajos de conversión siguen siendo locales.

El enlace devuelto en esta fase es local; será necesario desplegar el visor comercial independiente en Vercel para que funcione con el ordenador apagado. El bucket no necesita hacerse público para esa integración.

Prueba sin credenciales reales: `node tests/r2-test.mjs`.
