# Runs a command on a private, never-displayed Windows desktop (CreateDesktop), so a game client opened by it has no window on the user's
# screen, takes no focus and cannot grab the cursor or receive the user's keys. The child tree (bash -> node -> gradle -> java) inherits the desktop.
# usage: powershell -NoProfile -File hidden_run.ps1 <desktop name> <working dir> <command line...>   (exit code = the command's)
param([string]$Desk, [string]$Cwd, [Parameter(ValueFromRemainingArguments=$true)][string[]]$Cmd)
Add-Type @"
using System; using System.Runtime.InteropServices;
public class HD {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct STARTUPINFO { public int cb; public string lpReserved, lpDesktop, lpTitle; public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)] public struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr CreateDesktopW(string n, IntPtr dev, IntPtr dm, int fl, uint acc, IntPtr sa);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool CloseDesktop(IntPtr h);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CreateProcessW(string app, string cmd, IntPtr pa, IntPtr ta, bool inh, uint fl, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll")] public static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] public static extern bool GetExitCodeProcess(IntPtr h, out uint code);
}
"@
$h = [HD]::CreateDesktopW($Desk, [IntPtr]::Zero, [IntPtr]::Zero, 0, 0x10000000, [IntPtr]::Zero)
if ($h -eq [IntPtr]::Zero) { Write-Error "CreateDesktop failed $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"; exit 90 }
$si = New-Object HD+STARTUPINFO
$si.cb = [Runtime.InteropServices.Marshal]::SizeOf($si)
$si.lpDesktop = $Desk
$pi = New-Object HD+PROCESS_INFORMATION
$line = (($Cmd | ForEach-Object { '"' + $_ + '"' }) -join ' ')
if (-not [HD]::CreateProcessW([NullString]::Value, $line, [IntPtr]::Zero, [IntPtr]::Zero, $false, 0, [IntPtr]::Zero, $Cwd, [ref]$si, [ref]$pi)) { Write-Error "CreateProcess failed $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"; exit 91 }
[HD]::WaitForSingleObject($pi.hProcess, [uint32]::MaxValue) | Out-Null
$code = 0; [HD]::GetExitCodeProcess($pi.hProcess, [ref]$code) | Out-Null
[HD]::CloseDesktop($h) | Out-Null
exit $code
