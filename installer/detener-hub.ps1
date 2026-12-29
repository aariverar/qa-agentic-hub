# Cierra el hub de esta instalación (su Node, Python y navegador) para poder actualizarlo o desinstalarlo.
$root = Join-Path $PSScriptRoot 'runtime'
Get-CimInstance Win32_Process |
  Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 500
