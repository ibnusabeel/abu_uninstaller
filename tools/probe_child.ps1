$path='Software\Microsoft\Windows\CurrentVersion\Uninstall'
$name='PURGE-TEST'
try {
  $k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($path+'\'+$name, $true)
  if ($k -eq $null) { 'B=null' } else { 'B=True'; $k.Close() }
} catch { 'B FAILED: ' + $_.Exception.Message }