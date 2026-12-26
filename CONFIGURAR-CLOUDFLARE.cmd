@echo off
setlocal
set "CONFIG=%USERPROFILE%\.panel-3d-r2.env"
if not exist "%CONFIG%" (
  >"%CONFIG%" (
    echo R2_ENDPOINT=https://TU_ACCOUNT_ID.r2.cloudflarestorage.com
    echo R2_BUCKET=panel-3d
    echo R2_ACCESS_KEY_ID=
    echo R2_SECRET_ACCESS_KEY=
  )
)
echo Completa el archivo privado con los nuevos datos S3 de Cloudflare.
echo Guarda y cierra el Bloc de notas. Reinicia PANEL 3D.
start "" notepad.exe "%CONFIG%"
