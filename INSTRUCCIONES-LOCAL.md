# PANEL 3D — Estudio privado

Editor y visor reutilizables para cualquier proyecto. Este repositorio contiene únicamente la aplicación, el servidor, un entorno HDR de estudio (recurso genérico), el pipeline y pruebas con geometría sintética. No incluye modelos ni logotipos de clientes.

## Ejecutar en local con doble clic (Windows)

1. Instala Node.js 22+, Python 3.11+ y Blender 4.3+.
2. Descarga o clona el repositorio y ejecuta INICIAR-PANEL.cmd. La primera vez instala las dependencias necesarias.
3. Se abre la web local. Copia la clave privada que aparece en la consola. Mantén la consola abierta mientras trabajas.
4. Archivo de origen → subir un GLB → Procesar modelo. El servidor genera el visual y las colisiones automáticamente.

## Alternativa manual (PowerShell)
Instalar Node.js 22+, Python 3.11+ y Blender 4.3+. Blender y Python deben estar disponibles en PATH o se pueden especificar mediante variables BLENDER y PYTHON.

```powershell
cd pipeline
npm ci
cd ..
$env:ADMIN_TOKEN = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
$env:ADMIN_TOKEN
node server/server.mjs
```

Abrir http://127.0.0.1:8080 e introducir la clave generada. Si Blender no está en PATH, establecer antes de iniciar el servidor, por ejemplo, $env:BLENDER = "C:\Program Files\Blender Foundation\Blender 4.3\blender.exe" (adaptar a la instalación real).

## Flujo de trabajo
1. Abrir el panel: siempre se inicia un borrador vacío, sin modelo, referencias, logo ni parámetros anteriores.
2. Subir GLB autocontenido o .blend con recursos empaquetados en Archivo de origen. Analizar proyecto y procesar modelo. El análisis es por reglas; el convertidor utiliza Blender y glTF Transform. GitHub Pages solo sirve para previsualizar archivos ya preparados. La producción automática usa el servidor local.
3. Para modelos preparados, Opciones avanzadas permite importar el visual y colisión alineados. Aplicar y previsualizar. Ajustar navegación, iluminación y marca; comprobar en móvil/PC.
4. Preparar entrega congela la configuración y los archivos en data/ (fuera de Git). En local el enlace es local. Vercel/R2 aún no están integrados.
5. El botón + inicia un nuevo borrador y descarta el anterior tras confirmación si tiene archivos. Al recargar o cerrar el editor, se pierde el borrador temporal, incluso si se pulsó Guardar ajustes. Las entregas publicadas y los archivos de origen en el ordenador no se borran. No se leen ni se eliminan bases de datos del editor anterior.

La conversión automática solo admite .blend y GLB. Los demás formatos requieren conversión previa. Revisar escala, materiales, colisiones y experiencia antes de publicar. No hay generación automática de múltiples variantes visuales por proyecto todavía.

## Desarrollo
Los recursos ya compilados se encuentran en dist/. Para reconstruir el visor: cd source/viewer; npm ci; npm run build; copiar su dist/ al dist/viewer/ raíz preservando scene.json y assets/hdr/. El editor es estático (source/editor/ → dist/). Probar con node tests/server-test.mjs y demás tests/*.mjs.

El servidor escucha en localhost por defecto. No exponer sin HTTPS, autenticación robusta, backups, revisión de seguridad y límites de recursos para Blender. La carpeta data/ conserva entregas y trabajos de servidor; no se elimina al abrir un borrador. El alojamiento comercial es una fase posterior.
