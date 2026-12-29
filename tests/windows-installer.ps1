# Installs, updates and removes the program in a real Windows, as a management tool does: in silence
# and from the SYSTEM account. Needs an administrator, in a computer that can be thrown away.
#   powershell -File tests/windows-installer.ps1 path\to\PDF_KALAM-x-instalador.exe
param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = 'Stop'
$Installer = (Resolve-Path $Installer).Path
$folder = "$env:ProgramFiles\PDF Kalam"
$exe = "$folder\PDF Kalam.exe"
$policy = 'HKLM:\Software\Policies\Microsoft\Windows\System'
$uninstallKeys = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'

function Check($what, $value) { if (-not $value) { throw "NOT: $what" }; Write-Host "ok   $what" }
function Policy { (Get-ItemProperty $policy -ErrorAction SilentlyContinue).DefaultAssociationsConfiguration }
function Entry { Get-ItemProperty $uninstallKeys | Where-Object DisplayName -eq 'PDF Kalam' }

# Runs a program as SYSTEM, waits, and gives its exit code.
function AsSystem($file, $arguments) {
  $action = New-ScheduledTaskAction -Execute $file -Argument $arguments
  Register-ScheduledTask -TaskName PdfKalamTest -Action $action -User SYSTEM -RunLevel Highest -Force | Out-Null
  $from = Get-Date
  Start-ScheduledTask PdfKalamTest
  do {
    Start-Sleep 1
    if (((Get-Date) - $from).TotalSeconds -gt 240) { throw "Still running after 4 minutes: $file $arguments" }
    $state = (Get-ScheduledTask PdfKalamTest).State
    $code = (Get-ScheduledTaskInfo PdfKalamTest).LastTaskResult
  } while ($state -eq 'Running' -or $code -in 267009, 267011) # running, or not started yet
  Unregister-ScheduledTask PdfKalamTest -Confirm:$false
  Write-Host "     exit $code in $([int]((Get-Date) - $from).TotalSeconds) s: $arguments"
  $code
}
function Open($pdf) {
  $p = Start-Process $exe "`"$pdf`"" -PassThru
  $recent = "$env:APPDATA\PDF Kalam\recientes.json"
  for ($i = 0; $i -lt 60 -and -not (Test-Path $recent); $i++) { Start-Sleep 1 }
  Check 'the program opens a PDF, with its data in the profile of the person' ((Test-Path $recent) -and (Get-Content $recent -Raw) -match 'prueba')
  Check 'and nothing of theirs beside the program' (-not (Test-Path "$folder\PDF_KALAM-datos"))
  $p
}
function Close { Get-Process 'PDF Kalam' -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 3 }

$pdf = "$env:TEMP\prueba.pdf"
$content = "%PDF-1.4`n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj`ntrailer<</Root 1 0 R>>"
[IO.File]::WriteAllText($pdf, $content)

Check 'installs as SYSTEM' ((AsSystem $Installer '/S /PREDETERMINADA') -eq 0)
Check 'the program is in Program Files' (Test-Path $exe)
Check 'with the signing and the printing programs' ((Test-Path "$folder\resources\PDF_KALAM-firma.exe") -and (Test-Path "$folder\resources\PDF_KALAM-impresion.exe"))
Check 'with the settings of the company' ((Get-Content "$folder\resources\empresa\empresa.json" -Raw) -match 'Empresa de prueba')
$writers = (Get-Acl "$folder\resources\empresa\empresa.json").Access | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.FileSystemRights -match 'Write|Modify|FullControl' } | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value }
Check 'which only administrators and the system can change' (-not ($writers | Where-Object { $_ -notin 'S-1-5-18', 'S-1-5-32-544' -and $_ -notlike 'S-1-5-80-*' }))
Check 'it is in the list of installed programs' (Entry)
Write-Host "     $((Entry).DisplayName) $((Entry).DisplayVersion) $((Entry).Publisher) | $((Entry).QuietUninstallString)"
Check 'it is a candidate to open PDF files' ((Get-ItemProperty 'HKLM:\Software\RegisteredApplications').'PDF Kalam' -and (Get-ItemProperty 'HKLM:\Software\Classes\PDFKalam.pdf\shell\open\command').'(default)' -eq "`"$exe`" `"%1`"")
Check 'the policy for PDF files points to its file' ((Policy) -eq "$folder\resources\predeterminada.xml" -and ([xml](Get-Content (Policy) -Raw)).DefaultAssociations.Association.ProgId -eq 'PDFKalam.pdf')
Check 'it is in the Start menu of everybody' (Test-Path "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\PDF Kalam.lnk")

$open = Open $pdf
Check 'an update with the program open answers 1618' ((AsSystem $Installer '/S') -eq 1618)
Check 'and leaves it open and whole' (-not $open.HasExited -and (Test-Path "$folder\resources\app.asar"))
$uninstaller = (Entry).UninstallString -replace '^"([^"]+)".*', '$1'
AsSystem $uninstaller '/allusers /S' | Out-Null
Start-Sleep 12
Check 'nor is it removed while open' (-not $open.HasExited -and (Test-Path "$folder\resources\app.asar") -and (Entry))
Close

Set-Content "$folder\resources\de-antes.txt" 'x'
Check 'updates' ((AsSystem $Installer '/S') -eq 0)
Check 'the earlier files are gone' (-not (Test-Path "$folder\resources\de-antes.txt"))
Check 'and it is still the one for PDF files' ((Test-Path (Policy)) -and @(Entry).Count -eq 1)
Open $pdf | Out-Null
Close

AsSystem $uninstaller '/allusers /S' | Out-Null
for ($i = 0; $i -lt 60 -and (Entry); $i++) { Start-Sleep 1 }
Start-Sleep 2
Check 'removes the program' (-not (Test-Path $exe) -and -not (Entry))
Check 'its policy and what it registered' (-not (Policy) -and -not (Test-Path 'HKLM:\Software\Classes\PDFKalam.pdf') -and -not (Get-ItemProperty 'HKLM:\Software\RegisteredApplications').'PDF Kalam')
Check 'and keeps the data of the people' (Test-Path "$env:APPDATA\PDF Kalam\recientes.json")

New-Item $policy -Force | Out-Null
Set-ItemProperty $policy DefaultAssociationsConfiguration 'C:\otra.xml'
Check 'installs where there was another policy' ((AsSystem $Installer '/S /PREDETERMINADA') -eq 0)
Check 'which it does not change' ((Policy) -eq 'C:\otra.xml')

# A copy with sign-in, and one whose settings are damaged: neither opens the PDF.
$settings = "$folder\resources\empresa\empresa.json"
$one = '11111111-1111-4111-8111-111111111111'
foreach ($try in @("{`"signIn`":{`"tenantId`":`"$one`",`"clientId`":`"$one`"}}", '{"signIn":')) {
  [IO.File]::WriteAllText($settings, $try)
  Remove-Item "$env:APPDATA\PDF Kalam\recientes.json" -ErrorAction SilentlyContinue
  $p = Start-Process $exe "`"$pdf`"" -PassThru
  Start-Sleep 15
  Check "asks before opening anything with $try" (-not $p.HasExited -and -not (Test-Path "$env:APPDATA\PDF Kalam\recientes.json"))
  Close
}
Write-Host 'ALL OK'
