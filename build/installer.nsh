; What the installer does besides copying the program. electron-builder's own templates call these
; macros; its messages in silent mode, which nobody would see, are replaced with exit codes:
;   0     done
;   1618  the program is open: nothing was touched, try again later (Windows Installer's own code)
;   2     the earlier version could not be removed

!define PDF_PROGID "PDFKalam.pdf"
!define PDF_CAPABILITIES "Software\PDF Kalam\Capabilities"
!define PDF_POLICY "Software\Policies\Microsoft\Windows\System"
!define PDF_DEFAULTS "$INSTDIR\resources\predeterminada.xml"

; Windows does not let anybody write in the .exe of a program that is running, for any user of the
; computer. It is only opened, never written. An open program may have a PDF without saving, so it
; is never closed from here.
!macro customCheckAppRunning
  !define Q ${__LINE__}
  Push $0
  Push $1
  again_${Q}:
  StrCpy $1 0
  try_${Q}:
  IfFileExists "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 free_${Q}
  ClearErrors
  FileOpen $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
  IfErrors 0 close_${Q}
  ; An antivirus may be reading it, or the program may be closing.
  IntOp $1 $1 + 1
  Sleep 500
  IntCmp $1 6 0 try_${Q} 0
  IfSilent 0 ask_${Q}
  SetErrorLevel 1618
  Quit
  ask_${Q}:
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "PDF Kalam está abierto. Guarda tus documentos, cierra todas sus ventanas y pulsa Reintentar." IDRETRY again_${Q}
  SetErrorLevel 1618
  Quit
  close_${Q}:
  FileClose $0
  free_${Q}:
  ClearErrors
  Pop $1
  Pop $0
  !undef Q
!macroend

; $R0: what the uninstaller of the earlier version answered.
!macro customUnInstallCheck
  ${if} ${Errors}
  ${orIf} $R0 != 0
    IfSilent +2
    MessageBox MB_OK|MB_ICONEXCLAMATION "No se ha podido quitar la versión anterior de PDF Kalam ($R0)."
    SetErrorLevel 2
    Quit
  ${endif}
!macroend

!macro customInstall
  ; Tells the program that it is installed: each person's data go to their own profile.
  FileOpen $0 "$INSTDIR\resources\instalado" w
  FileClose $0
  File "/oname=${PDF_DEFAULTS}" "${BUILD_RESOURCES_DIR}\predeterminada.xml"

  ; Among the programs that open PDF files, in "Open with" and in the Settings of Windows.
  WriteRegStr HKLM "Software\Classes\${PDF_PROGID}" "" "Documento PDF"
  WriteRegStr HKLM "Software\Classes\${PDF_PROGID}\DefaultIcon" "" "$appExe,0"
  WriteRegStr HKLM "Software\Classes\${PDF_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr HKLM "Software\Classes\.pdf\OpenWithProgids" "${PDF_PROGID}" ""
  WriteRegStr HKLM "${PDF_CAPABILITIES}" "ApplicationName" "PDF Kalam"
  WriteRegStr HKLM "${PDF_CAPABILITIES}" "ApplicationDescription" "Leer, imprimir, editar y firmar PDF"
  WriteRegStr HKLM "${PDF_CAPABILITIES}" "ApplicationIcon" "$appExe,0"
  WriteRegStr HKLM "${PDF_CAPABILITIES}\FileAssociations" ".pdf" "${PDF_PROGID}"
  WriteRegStr HKLM "Software\RegisteredApplications" "PDF Kalam" "${PDF_CAPABILITIES}"

  ; /PREDETERMINADA: PDF files open with this program, through the policy of Windows, at each
  ; person's next sign-in. A policy that points to another file is somebody else's and stays.
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/PREDETERMINADA" $1
  ${ifNot} ${Errors}
    ReadRegStr $1 HKLM "${PDF_POLICY}" "DefaultAssociationsConfiguration"
    ${if} $1 == ""
      WriteRegStr HKLM "${PDF_POLICY}" "DefaultAssociationsConfiguration" "${PDF_DEFAULTS}"
    ${endif}
  ${endif}
  ClearErrors
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ReadRegStr $1 HKLM "${PDF_POLICY}" "DefaultAssociationsConfiguration"
    ${if} $1 == "${PDF_DEFAULTS}"
      DeleteRegValue HKLM "${PDF_POLICY}" "DefaultAssociationsConfiguration"
    ${endif}
    DeleteRegValue HKLM "Software\RegisteredApplications" "PDF Kalam"
    DeleteRegKey HKLM "Software\PDF Kalam"
    DeleteRegValue HKLM "Software\Classes\.pdf\OpenWithProgids" "${PDF_PROGID}"
    DeleteRegKey HKLM "Software\Classes\${PDF_PROGID}"
  ${endif}
!macroend
