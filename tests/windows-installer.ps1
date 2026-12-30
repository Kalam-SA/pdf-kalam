# Installs, updates and removes the program in a real Windows, as a management tool does: in silence
# and from the SYSTEM account. Needs an administrator, in a computer that can be thrown away.
#   powershell -File tests/windows-installer.ps1 a.msi b.msi b.sha256
# b.msi: a later version with other files, listed in b.sha256 as `sha256sum` does.
param([Parameter(Mandatory)][string]$First, [Parameter(Mandatory)][string]$Second, [Parameter(Mandatory)][string]$Sums)
$ErrorActionPreference = 'Stop'
$First = (Resolve-Path $First).Path
$Second = (Resolve-Path $Second).Path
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
# Windows Installer, in silence. After a failure nobody expected, the end of its log.
function Msi($arguments, $expected = 0) {
  $log = "$env:SystemRoot\Temp\pdf-kalam.log"
  $code = AsSystem "$env:SystemRoot\System32\msiexec.exe" "$arguments /qn /norestart /l*v `"$log`""
  if ($code -ne $expected) { Get-Content $log | Select-String 'error|return value 3|Abierto|1722' | Select-Object -Last 25 | Out-Host }
  $code -eq $expected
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

Check 'installs as SYSTEM' (Msi "/i `"$First`" PREDETERMINADA=1")
Check 'the program is in Program Files' (Test-Path $exe)
Check 'with the signing and the printing programs' ((Test-Path "$folder\resources\PDF_KALAM-firma.exe") -and (Test-Path "$folder\resources\PDF_KALAM-impresion.exe"))
Check 'with the settings of the company' ((Get-Content "$folder\resources\empresa\empresa.json" -Raw) -match 'Empresa de prueba')
$writers = (Get-Acl "$folder\resources\empresa\empresa.json").Access | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.FileSystemRights -match 'Write|Modify|FullControl' } | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value }
Check 'which only administrators and the system can change' (-not ($writers | Where-Object { $_ -notin 'S-1-5-18', 'S-1-5-32-544' -and $_ -notlike 'S-1-5-80-*' }))
Check 'it is in the list of installed programs, once' (@(Entry).Count -eq 1)
$old = (Entry).DisplayVersion
Write-Host "     $((Entry).DisplayName) $old $((Entry).Publisher) | $((Entry).UninstallString)"
Check 'it is a candidate to open PDF files' ((Get-ItemProperty 'HKLM:\Software\RegisteredApplications').'PDF Kalam' -and (Get-ItemProperty 'HKLM:\Software\Classes\PDFKalam.pdf\shell\open\command').'(default)' -eq "`"$exe`" `"%1`"")
Check 'the policy for PDF files points to its file' ((Policy) -eq "$folder\resources\predeterminada.xml" -and ([xml](Get-Content (Policy) -Raw)).DefaultAssociations.Association.ProgId -eq 'PDFKalam.pdf')
Check 'it is in the Start menu and the desktop of everybody' ((Test-Path "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\PDF Kalam.lnk") -and (Test-Path "$env:PUBLIC\Desktop\PDF Kalam.lnk"))

$open = Open $pdf
Check 'an update with the program open answers 1603' (Msi "/i `"$Second`"" 1603)
Check 'and leaves it open and whole' (-not $open.HasExited -and (Test-Path "$folder\resources\app.asar") -and (Entry).DisplayVersion -eq $old)
Check 'nor is it removed while open' (Msi "/x `"$First`"" 1603)
Check 'and it is still open and whole' (-not $open.HasExited -and (Test-Path "$folder\resources\app.asar") -and (Entry))
Close

Check 'updates, without saying again that it is for PDF files' (Msi "/i `"$Second`"")
Check 'to the new version, and only that one is left' (@(Entry).Count -eq 1 -and (Entry).DisplayVersion -ne $old)
$expected = @{}
Get-Content $Sums | ForEach-Object { $sum, $name = $_ -split '\s+\*?\.?/?', 2; $expected[$name.Replace('/', '\')] = $sum }
$found = @{}
Get-ChildItem $folder -Recurse -File | ForEach-Object { $found[$_.FullName.Substring($folder.Length + 1)] = (Get-FileHash $_.FullName).Hash.ToLower() }
$wrong = @($expected.Keys | Where-Object { $found[$_] -ne $expected[$_] }) + @($found.Keys | Where-Object { -not $expected.ContainsKey($_) -and $_ -notin 'resources\instalado', 'resources\predeterminada.xml' })
$wrong | Select-Object -First 10 | Out-Host
Check "its $($expected.Count) files are there, and none of the earlier ones" ($expected.Count -gt 20 -and -not $wrong)
Check 'and it is still the one for PDF files' ((Policy) -eq "$folder\resources\predeterminada.xml" -and (Test-Path (Policy)))
Open $pdf | Out-Null
Close
# Opens and closes many times, in several languages and with nothing attached to it.
$before = Get-WinUserLanguageList
$slowest = 0
foreach ($tag in 'es-CL', 'en-US', 'pt-PT', 'es-ES', 'es-ES', 'en-US', 'pt-PT', 'es-ES', 'pt-PT', 'es-ES', 'en-US', 'es-ES') {
  Set-WinUserLanguageList $tag -Force -WarningAction SilentlyContinue
  Remove-Item "$env:APPDATA\PDF Kalam\recientes.json" -ErrorAction SilentlyContinue
  $from = Get-Date
  $p = Start-Process $exe "`"$pdf`"" -PassThru
  while (-not (Test-Path "$env:APPDATA\PDF Kalam\recientes.json")) {
    if (((Get-Date) - $from).TotalSeconds -gt 30) { throw "NOT: opens every time (stuck in $tag)" }
    Start-Sleep -Milliseconds 200
  }
  $slowest = [Math]::Max($slowest, ((Get-Date) - $from).TotalSeconds)
  Start-Sleep 2 # The window comes a little after the PDF is read.
  # As a person does, not by force.
  $p.CloseMainWindow() | Out-Null
  if (-not $p.WaitForExit(15000)) { Write-Host "     closed by force in $tag"; Close }
}
Set-WinUserLanguageList $before -Force -WarningAction SilentlyContinue
Check "opens 12 times out of 12, the slowest in $([Math]::Round($slowest, 1)) s" $true
Check 'an older version does not go over it' ((Msi "/i `"$First`"" 1603) -and (Entry).DisplayVersion -ne $old)
Check 'the same version can be installed again' ((Msi "/i `"$Second`"") -and (Test-Path $exe) -and @(Entry).Count -eq 1)

Check 'removes the program' ((Msi "/x `"$Second`"") -and -not (Test-Path $folder) -and -not (Entry))
Check 'its policy and what it registered' (-not (Policy) -and -not (Test-Path 'HKLM:\Software\Classes\PDFKalam.pdf') -and -not (Get-ItemProperty 'HKLM:\Software\RegisteredApplications').'PDF Kalam')
Check 'and keeps the data of the people' (Test-Path "$env:APPDATA\PDF Kalam\recientes.json")

New-Item $policy -Force | Out-Null
Set-ItemProperty $policy DefaultAssociationsConfiguration 'C:\otra.xml'
Check 'installs where there was another policy' (Msi "/i `"$Second`" PREDETERMINADA=1")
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
