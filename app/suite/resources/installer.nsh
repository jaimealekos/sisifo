; Pasos propios del instalador de Sísifo (electron-builder los inserta en su guion NSIS).

; La plantilla solo incluye esto si no hay customCheckAppRunning, y _CHECK_APP_RUNNING lo usa.
!include "getProcessInfo.nsh"
Var pid

; Sísifo vive en la bandeja y no atiende el cierre de ventana: se le pide el cierre ordenado con
; «--quit» para que guarde, y se espera hasta 20 s antes del procedimiento habitual.
!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
    ${if} $R0 == 0
      Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --quit'
      ${for} $R1 1 20
        Sleep 1000
        !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
        ${if} $R0 != 0
          ${exitfor}
        ${endif}
      ${next}
    ${endif}
  ${endif}
  !insertmacro _CHECK_APP_RUNNING
!macroend

; Marca de instalación: con ella los datos van a %LOCALAPPDATA%\Sisifo\datos y no a esta carpeta,
; que se borra entera en cada actualización (suite/src/portable.ts).
!macro customInstall
  FileOpen $0 "$INSTDIR\instalado.txt" w
  FileWrite $0 "Sisifo se instalo con el instalador: no borres este fichero."
  FileClose $0
!macroend

; Al desinstalar (no al actualizar) se quita el arranque con Windows. Los datos se conservan.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    ; Claves de «Abrir desde otros programas» (suite/src/windows-integration.ts).
    DeleteRegValue HKCU "Software\RegisteredApplications" "Sisifo"
    DeleteRegValue HKCU "Software\Classes\.ics\OpenWithProgids" "Sisifo.ics"
    DeleteRegValue HKCU "Software\Classes\.vcf\OpenWithProgids" "Sisifo.vcf"
    DeleteRegKey HKCU "Software\Classes\Sisifo.ics"
    DeleteRegKey HKCU "Software\Classes\Sisifo.vcf"
    DeleteRegKey HKCU "Software\Classes\Sisifo.mailto"
    DeleteRegKey HKCU "Software\Sisifo"
  ${endIf}
!macroend
