# Inno Setup pads the version strings of the installer with spaces ("FullWidget            "), and SignPath compares
# them exactly with its artifact configuration (build/signpath/installer.xml). This cuts the padding off, in place:
# the file keeps its size, and nothing but the version resource changes. Run it before signing, never after.
# Usage: trim-version-info.ps1 -Path dist\FullWidget-2.3.0-setup.exe -Version 2.3.0
param([Parameter(Mandatory)] [string]$Path, [Parameter(Mandatory)] [string]$Version)
$ErrorActionPreference = 'Stop'
$file = (Resolve-Path -LiteralPath $Path).ProviderPath
$bytes = [IO.File]::ReadAllBytes($file)
$text = [Text.Encoding]::GetEncoding(28591).GetString($bytes) # one character per byte, to search in
$utf16 = { param($s) [Text.Encoding]::GetEncoding(28591).GetString([Text.Encoding]::Unicode.GetBytes($s)) }

# the version resource: wLength, wValueLength, wType, then its key
$key = $text.IndexOf((& $utf16 "VS_VERSION_INFO`0"), [StringComparison]::Ordinal)
if ($key -lt 6) { throw "$file has no version resource" }
$start = $key - 6
$end = $start + [BitConverter]::ToUInt16($bytes, $start)

$values = @{}
foreach ($name in 'CompanyName', 'FileDescription', 'FileVersion', 'LegalCopyright', 'ProductName', 'OriginalFileName', 'ProductVersion') {
  $k = $text.IndexOf((& $utf16 "$name`0"), $start, $end - $start, [StringComparison]::Ordinal)
  if ($k -lt 0) { continue }
  $v = $k + ($name.Length + 1) * 2
  $v += (4 - ($v - $start) % 4) % 4 # the value starts on a 4-byte boundary
  $n = 0
  while ($v + $n * 2 -lt $end -and [BitConverter]::ToUInt16($bytes, $v + $n * 2) -ne 0) { $n++ }
  $value = [Text.Encoding]::Unicode.GetString($bytes, $v, $n * 2)
  $trimmed = $value.TrimEnd(' ')
  for ($i = $trimmed.Length * 2; $i -lt $n * 2; $i++) { $bytes[$v + $i] = 0 }
  if ($trimmed.Length -lt $n) {
    # wValueLength counts characters, the closing zero included
    [BitConverter]::GetBytes([uint16]($trimmed.Length + 1)).CopyTo($bytes, $k - 4)
  }
  $values[$name] = $trimmed
}
if ($values.ProductName -cne 'FullWidget') { throw "ProductName is '$($values.ProductName)', not 'FullWidget'" }
if ($values.ProductVersion -cne $Version) { throw "ProductVersion is '$($values.ProductVersion)', not '$Version'" }
[IO.File]::WriteAllBytes($file, $bytes)

# what Windows reads from it now
if ($env:OS -eq 'Windows_NT') {
  $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($file)
  if ($info.ProductName -cne 'FullWidget' -or $info.ProductVersion -cne $Version) { throw "Windows reads '$($info.ProductName)' '$($info.ProductVersion)' from $file" }
}
