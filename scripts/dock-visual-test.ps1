param(
  [Parameter(Mandatory = $true)][string]$SetupExe,
  [Parameter(Mandatory = $true)][string]$OutDir
)

$ErrorActionPreference = "Continue"
$ProgressPreference = "SilentlyContinue"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$logPath = Join-Path $OutDir "log.txt"

function Log([string]$Message) {
  $line = "[{0:HH:mm:ss}] {1}" -f (Get-Date), $Message
  Add-Content -Path $logPath -Value $line
  Write-Host $line
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class DockTestWin {
  public const int KEYEVENTF_KEYUP = 0x0002;
  public const int MOUSEEVENTF_LEFTDOWN = 0x0002;
  public const int MOUSEEVENTF_LEFTUP = 0x0004;
  public const byte VK_LWIN = 0x5B;
  public const byte VK_ESCAPE = 0x1B;
  public const int SW_MINIMIZE = 6;
  public const int SW_RESTORE = 9;
  public const int GWL_EXSTYLE = -20;
  public const int WS_EX_TRANSPARENT = 0x00000020;
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint uiAction, uint uiParam, ref ANIMATIONINFO pvParam, uint fWinIni);
  [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint uiAction, uint uiParam, IntPtr pvParam, uint fWinIni);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)]
  public struct ANIMATIONINFO {
    public uint cbSize;
    public int iMinAnimate;
  }
  public static string WindowTitle(IntPtr h) {
    var sb = new StringBuilder(512);
    GetWindowText(h, sb, sb.Capacity);
    return sb.ToString();
  }
  public static string WindowClass(IntPtr h) {
    var sb = new StringBuilder(256);
    GetClassName(h, sb, sb.Capacity);
    return sb.ToString();
  }
  public static List<IntPtr> ListWindows() {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => { list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
}
"@

function Save-Shot([string]$Name) {
  $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bmp.Size)
  $path = Join-Path $OutDir "$Name.png"
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
  Log "shot $Name $($bounds.Width)x$($bounds.Height)"
}

function Invoke-WinTap {
  [DockTestWin]::keybd_event([DockTestWin]::VK_LWIN, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  [DockTestWin]::keybd_event([DockTestWin]::VK_LWIN, 0, [DockTestWin]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
}

function Invoke-Escape {
  [DockTestWin]::keybd_event([DockTestWin]::VK_ESCAPE, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
  [DockTestWin]::keybd_event([DockTestWin]::VK_ESCAPE, 0, [DockTestWin]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
}

function Move-Pointer([int]$X, [int]$Y) {
  [void][DockTestWin]::SetCursorPos($X, $Y)
}

function Invoke-ClickAt([int]$X, [int]$Y) {
  Move-Pointer $X $Y
  Start-Sleep -Milliseconds 100
  [DockTestWin]::mouse_event([DockTestWin]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 50
  [DockTestWin]::mouse_event([DockTestWin]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
}

function Get-PrimaryBounds {
  return [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
}

function Show-Dock {
  $b = Get-PrimaryBounds
  Move-Pointer ([int]($b.Left + $b.Width / 2)) ($b.Bottom - 4)
  Start-Sleep -Milliseconds 900
}

function Enable-Animations {
  try {
    $anim = New-Object DockTestWin+ANIMATIONINFO
    $anim.cbSize = [uint32]8
    $anim.iMinAnimate = 1
    [void][DockTestWin]::SystemParametersInfo(0x0049, $anim.cbSize, [ref]$anim, 3)
    [void][DockTestWin]::SystemParametersInfo(0x1043, 0, [IntPtr]1, 3)
    Log "animations enabled"
  } catch {
    Log "animations enable failed: $($_.Exception.Message)"
  }
}

function Hide-HostWindow {
  foreach ($p in Get-Process -ErrorAction SilentlyContinue) {
    $title = ""
    try { $title = $p.MainWindowTitle } catch { }
    if ($title -match "GitHub|Host" -and $p.MainWindowHandle -ne [IntPtr]::Zero) {
      [void][DockTestWin]::ShowWindow($p.MainWindowHandle, [DockTestWin]::SW_MINIMIZE)
      Log "minimized host '$title' pid=$($p.Id)"
    }
  }
}

function Get-MuelleRect {
  $hwnd = [DockTestWin]::FindWindow("MuelleWindow", $null)
  if ($hwnd -eq [IntPtr]::Zero) {
    $hwnd = [DockTestWin]::FindWindow([NullString]::Value, "Muelle")
  }
  if ($hwnd -eq [IntPtr]::Zero) {
    foreach ($h in [DockTestWin]::ListWindows()) {
      $cls = [DockTestWin]::WindowClass($h)
      $title = [DockTestWin]::WindowTitle($h)
      if ($cls -eq "MuelleWindow" -or $title -eq "Muelle") {
        $ex = [DockTestWin]::GetWindowLong($h, [DockTestWin]::GWL_EXSTYLE)
        if (($ex -band [DockTestWin]::WS_EX_TRANSPARENT) -eq 0) {
          $hwnd = $h
          break
        }
        if ($hwnd -eq [IntPtr]::Zero) { $hwnd = $h }
      }
    }
  }
  if ($hwnd -eq [IntPtr]::Zero) { return $null }
  $rect = New-Object DockTestWin+RECT
  if (-not [DockTestWin]::GetWindowRect($hwnd, [ref]$rect)) { return $null }
  return $rect
}

function Wait-ProcessName([string]$Name, [int]$Seconds) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    if (Get-Process -Name $Name -ErrorAction SilentlyContinue) { return $true }
    Start-Sleep -Milliseconds 400
  }
  return $false
}

function Write-PrefConfig {
  $dir = Join-Path $env:APPDATA "SwiftWheel"
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $notepad = Join-Path $env:WINDIR "System32\notepad.exe"
  $calc = Join-Path $env:WINDIR "System32\calc.exe"
  $cfg = @{
    language                    = "en"
    uiLanguage                  = "en"
    appearanceTheme             = "black"
    openAtLogin                 = $false
    enableMouseTrigger          = $false
    mainStartMenuDiscoveryDone  = $true
    persistenceMeta             = @{ isFirstRunCompleted = $true }
    modules                     = @{
      radial    = $true
      shiftdrop = $true
      capture   = $false
      preview   = $false
      dock      = $true
    }
    dock                        = @{
      enabled         = $true
      iconSize        = 40
      liftPx          = 6
      magnification   = $false
      autoHide        = $true
      autoHideDelayMs = 150
      position        = "bottom"
      monitor         = "primary"
      pinsSeeded      = $true
      pins            = @(
        @{ id = "notepad"; label = "Notepad"; command = $notepad; commandType = "app"; iconPath = "" }
        @{ id = "calc"; label = "Calculator"; command = $calc; commandType = "app"; iconPath = "" }
      )
    }
  }
  $json = $cfg | ConvertTo-Json -Depth 8
  Set-Content -Path (Join-Path $dir "config-v2.json") -Value $json -Encoding UTF8
  Log "wrote $dir\config-v2.json"
}

function Find-SwiftWheelExe {
  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "Programs\SwiftWheel\SwiftWheel.exe"),
    "C:\Program Files\SwiftWheel\SwiftWheel.exe",
    (Join-Path $env:LOCALAPPDATA "Programs\vor\SwiftWheel.exe")
  )
  foreach ($c in $candidates) {
    if (Test-Path $c) { return $c }
  }
  $found = Get-ChildItem -Path "$env:LOCALAPPDATA\Programs", "$env:ProgramFiles", "${env:ProgramFiles(x86)}" -Filter SwiftWheel.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { return $found.FullName }
  return $null
}

function Invoke-UiName([string]$Name) {
  try {
    Add-Type -AssemblyName UIAutomationClient
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    $cond = New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::NameProperty, $Name)
    $el = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
    if ($null -eq $el) { return $false }
    $pattern = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $pattern.Invoke()
    Log "UIA invoked $Name"
    return $true
  } catch {
    Log "UIA $Name failed: $($_.Exception.Message)"
    return $false
  }
}

function Dump-State([string]$Label) {
  Log "--- state $Label ---"
  $fg = [DockTestWin]::GetForegroundWindow()
  $fgPid = [uint32]0
  [void][DockTestWin]::GetWindowThreadProcessId($fg, [ref]$fgPid)
  Log ("foreground class='{0}' title='{1}' pid={2}" -f [DockTestWin]::WindowClass($fg), [DockTestWin]::WindowTitle($fg), $fgPid)
  Get-Process | Where-Object {
    $_.ProcessName -match "muelle|SwiftWheel|notepad|Calculator|SearchHost|StartMenu|ShellExperience"
  } | ForEach-Object {
    Log ("proc {0} pid={1} title='{2}'" -f $_.ProcessName, $_.Id, $_.MainWindowTitle)
  }
  foreach ($h in [DockTestWin]::ListWindows()) {
    $cls = [DockTestWin]::WindowClass($h)
    $title = [DockTestWin]::WindowTitle($h)
    if ($cls -eq "MuelleWindow" -or $title -eq "Muelle") {
      $visible = [DockTestWin]::IsWindowVisible($h)
      $ex = [DockTestWin]::GetWindowLong($h, [DockTestWin]::GWL_EXSTYLE)
      $r = New-Object DockTestWin+RECT
      [void][DockTestWin]::GetWindowRect($h, [ref]$r)
      Log ("win Muelle class='{0}' title='{1}' vis={2} ex=0x{3:X} {4},{5} {6}x{7}" -f $cls, $title, $visible, $ex, $r.Left, $r.Top, ($r.Right - $r.Left), ($r.Bottom - $r.Top))
    }
  }
  $rect = Get-MuelleRect
  if ($rect) {
    Log ("MuelleWindow {0},{1} {2}x{3}" -f $rect.Left, $rect.Top, ($rect.Right - $rect.Left), ($rect.Bottom - $rect.Top))
  } else {
    Log "MuelleWindow not found"
  }
}

Log "setup $SetupExe"
Log ("OS " + (Get-CimInstance Win32_OperatingSystem).Caption + " " + [Environment]::OSVersion.VersionString)
$b = Get-PrimaryBounds
Log "screen $($b.Width)x$($b.Height) (1920x1080 not forced — DEVMODE P/Invoke AVs this runner)"
Enable-Animations
Write-PrefConfig

Log "silent install"
$inst = Start-Process -FilePath $SetupExe -ArgumentList "/S" -Wait -PassThru
Log "installer exit $($inst.ExitCode)"
Start-Sleep -Seconds 3

$exe = Find-SwiftWheelExe
if (-not $exe) {
  Log "SwiftWheel.exe missing after install"
  Get-ChildItem "$env:LOCALAPPDATA\Programs" -ErrorAction SilentlyContinue | ForEach-Object { Log $_.FullName }
  Save-Shot "z_install_failed"
  throw "SwiftWheel.exe not found"
}
Log "exe $exe"

Log "launch SwiftWheel"
Start-Process -FilePath $exe
$gotMuelle = Wait-ProcessName "muelle" 75
Log "muelle process=$gotMuelle"
[void](Wait-ProcessName "SwiftWheel" 20)
Start-Sleep -Seconds 4
Hide-HostWindow
Dump-State "after-launch"

$ffmpeg = Start-Process -FilePath "ffmpeg" -ArgumentList @(
  "-y", "-f", "gdigrab", "-framerate", "15", "-draw_mouse", "1", "-i", "desktop",
  "-t", "95", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-crf", "22",
  (Join-Path $OutDir "dock_visual_scenarios.mp4")
) -PassThru -WindowStyle Hidden
Log "ffmpeg pid $($ffmpeg.Id)"
Start-Sleep -Seconds 2

Show-Dock
Dump-State "idle"
Save-Shot "a_dock_idle"

Show-Dock
Invoke-WinTap
Start-Sleep -Seconds 2.8
Dump-State "start-open"
Save-Shot "b_start_open"

Show-Dock
Invoke-WinTap
Start-Sleep -Seconds 1.8
Show-Dock
Dump-State "start-closed"
Save-Shot "c_start_closed"

Show-Dock
Start-Process (Join-Path $env:WINDIR "System32\notepad.exe")
Start-Sleep -Seconds 2.6
Dump-State "notepad"
Save-Shot "d_notepad_open"

Start-Process (Join-Path $env:WINDIR "System32\calc.exe")
Start-Sleep -Seconds 2.8
Dump-State "calculator"
Save-Shot "d_calculator_open"

Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1.8
Get-Process Calculator*, calc*, CalculatorApp -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2.2
Show-Dock
Dump-State "apps-closed"
Save-Shot "d_apps_closed"

Show-Dock
Start-Sleep -Milliseconds 600
$rect = Get-MuelleRect
$b = Get-PrimaryBounds
if ($rect) {
  $midY = [int](($rect.Top + $rect.Bottom) / 2)
  if ($midY -lt ($b.Bottom - 80)) { $midY = $b.Bottom - 24 }
  $clockX = $rect.Right - 40
  $overflowX = $rect.Left + [int](($rect.Right - $rect.Left) * 0.62)
  Log "click clock $clockX,$midY overflow $overflowX,$midY"
  Save-Shot "e_status_cluster"
  Invoke-ClickAt $clockX $midY
  Start-Sleep -Seconds 2.2
  Dump-State "clock-click"
  Save-Shot "e_clock_notifications"
  Invoke-Escape
  Start-Sleep -Milliseconds 500
  Show-Dock
  Invoke-ClickAt $overflowX $midY
  Start-Sleep -Seconds 2.2
  Dump-State "overflow-click"
  Save-Shot "e_tray_overflow"
  Invoke-Escape
} else {
  Log "no MuelleWindow — clicking the right of the bottom strip"
  $clockX = [int]($b.Left + $b.Width * 0.62)
  $midY = $b.Bottom - 24
  Save-Shot "e_status_cluster"
  Invoke-ClickAt $clockX $midY
  Start-Sleep -Seconds 2.0
  Save-Shot "e_clock_notifications"
  Invoke-Escape
  Start-Sleep -Milliseconds 400
  Show-Dock
  Invoke-ClickAt ([int]($clockX - 80)) $midY
  Start-Sleep -Seconds 2.0
  Save-Shot "e_tray_overflow"
  Invoke-Escape
}

Invoke-Escape
Start-Sleep -Milliseconds 400
Hide-HostWindow
Log "second instance opens settings"
Start-Process -FilePath $exe
Start-Sleep -Seconds 5
$sw = Get-Process SwiftWheel -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
if ($sw) {
  $hwnd = $sw.MainWindowHandle
  [void][DockTestWin]::ShowWindow($hwnd, [DockTestWin]::SW_RESTORE)
  [void][DockTestWin]::SetForegroundWindow($hwnd)
  $wr = New-Object DockTestWin+RECT
  if ([DockTestWin]::GetWindowRect($hwnd, [ref]$wr)) {
    Log ("settings hwnd {0},{1} {2}x{3}" -f $wr.Left, $wr.Top, ($wr.Right - $wr.Left), ($wr.Bottom - $wr.Top))
  }
}
if (-not (Invoke-UiName "Dock")) {
  if ($sw) {
    $hwnd = $sw.MainWindowHandle
    $wr = New-Object DockTestWin+RECT
    if ([DockTestWin]::GetWindowRect($hwnd, [ref]$wr)) {
      $navX = $wr.Left + 90
      foreach ($yOff in 220, 260, 300, 340, 380, 420) {
        Invoke-ClickAt $navX ($wr.Top + $yOff)
        Start-Sleep -Milliseconds 250
      }
    }
  }
}
Start-Sleep -Seconds 1.8
Dump-State "settings-dock"
Save-Shot "f_settings_dock"

Log "waiting for ffmpeg"
try { Wait-Process -Id $ffmpeg.Id -Timeout 50 -ErrorAction SilentlyContinue } catch { }
if (-not $ffmpeg.HasExited) {
  Log "ffmpeg still running — stopping"
  Stop-Process -Id $ffmpeg.Id -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 1
Log "done"
exit 0
