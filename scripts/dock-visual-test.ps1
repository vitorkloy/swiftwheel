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
using System.Runtime.InteropServices;
public class DockTestWin {
  public const int KEYEVENTF_KEYUP = 0x0002;
  public const int MOUSEEVENTF_LEFTDOWN = 0x0002;
  public const int MOUSEEVENTF_LEFTUP = 0x0004;
  public const byte VK_LWIN = 0x5B;
  public const byte VK_ESCAPE = 0x1B;
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool EnumDisplaySettings(string deviceName, int modeNum, ref DEVMODE devMode);
  [DllImport("user32.dll")] public static extern int ChangeDisplaySettings(ref DEVMODE devMode, int flags);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra;
    public int dmFields, dmPositionX, dmPositionY, dmDisplayOrientation, dmDisplayFixedOutput;
    public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels;
    public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency;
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
  Start-Sleep -Milliseconds 60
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
  Start-Sleep -Milliseconds 80
  [DockTestWin]::mouse_event([DockTestWin]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
  [DockTestWin]::mouse_event([DockTestWin]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
}

function Get-PrimaryBounds {
  return [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
}

function Show-Dock {
  $b = Get-PrimaryBounds
  Move-Pointer ([int]($b.Left + $b.Width / 2)) ($b.Bottom - 2)
  Start-Sleep -Milliseconds 700
}

function Hide-DockPointer {
  $b = Get-PrimaryBounds
  Move-Pointer ([int]($b.Left + $b.Width / 2)) ([int]($b.Top + $b.Height / 2))
  Start-Sleep -Milliseconds 900
}

function Get-MuelleRect {
  $hwnd = [DockTestWin]::FindWindow("MuelleWindow", $null)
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

function Try-SetResolution([int]$Width, [int]$Height) {
  $b = Get-PrimaryBounds
  Log "request ${Width}x${Height}; current Forms bounds $($b.Width)x$($b.Height)"
  # DEVMODE P/Invoke layout is easy to get wrong and can AV the runner.
  # GitHub windows-latest is typically already 1920x1080; skip the mode change.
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
  Get-Process | Where-Object {
    $_.ProcessName -match "muelle|SwiftWheel|notepad|Calculator|SearchHost|StartMenu|ShellExperience"
  } | ForEach-Object {
    Log ("proc {0} pid={1} title='{2}'" -f $_.ProcessName, $_.Id, $_.MainWindowTitle)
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
try { Try-SetResolution 1920 1080 } catch { Log "resolution change skipped: $($_.Exception.Message)" }
$b = Get-PrimaryBounds
Log "screen $($b.Width)x$($b.Height)"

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
Dump-State "after-launch"

$ffmpeg = Start-Process -FilePath "ffmpeg" -ArgumentList @(
  "-y", "-f", "gdigrab", "-framerate", "12", "-draw_mouse", "1", "-i", "desktop",
  "-t", "70", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-crf", "23",
  (Join-Path $OutDir "dock_visual_scenarios.mp4")
) -PassThru -WindowStyle Hidden
Log "ffmpeg pid $($ffmpeg.Id)"
Start-Sleep -Seconds 2

# a) idle dock at new size
Show-Dock
Dump-State "idle"
Save-Shot "a_dock_idle"

# b) Win opens Start; dock should stay visible / sit under Start
Hide-DockPointer
Start-Sleep -Milliseconds 400
Invoke-WinTap
Start-Sleep -Seconds 2.4
Dump-State "start-open"
Save-Shot "b_start_open"

# c) Win again closes Start
Invoke-WinTap
Start-Sleep -Seconds 1.6
Dump-State "start-closed"
Save-Shot "c_start_closed"

# d) Notepad + Calculator open/close (bounce / genie)
Show-Dock
Start-Process (Join-Path $env:WINDIR "System32\notepad.exe")
Start-Sleep -Seconds 2.2
Dump-State "notepad"
Save-Shot "d_notepad_open"

Start-Process (Join-Path $env:WINDIR "System32\calc.exe")
Start-Sleep -Seconds 2.4
Dump-State "calculator"
Save-Shot "d_calculator_open"

Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1.6
Get-Process Calculator*, calc*, CalculatorApp -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2.0
Show-Dock
Dump-State "apps-closed"
Save-Shot "d_apps_closed"

# e) status cluster on the right: clock -> Win+N, ^ -> overflow
Show-Dock
Start-Sleep -Milliseconds 500
$rect = Get-MuelleRect
if ($rect) {
  $midY = [int](($rect.Top + $rect.Bottom) / 2)
  $clockX = $rect.Right - 36
  $overflowX = $rect.Right - [int](($rect.Right - $rect.Left) * 0.18)
  if ($overflowX -lt ($rect.Left + 8)) { $overflowX = $rect.Right - 200 }
  Log "click clock $clockX,$midY overflow $overflowX,$midY"
  Save-Shot "e_status_cluster"
  Invoke-ClickAt $clockX $midY
  Start-Sleep -Seconds 2.0
  Dump-State "clock-click"
  Save-Shot "e_clock_notifications"
  Invoke-Escape
  Start-Sleep -Milliseconds 500
  Show-Dock
  Invoke-ClickAt $overflowX $midY
  Start-Sleep -Seconds 2.0
  Dump-State "overflow-click"
  Save-Shot "e_tray_overflow"
  Invoke-Escape
} else {
  Log "no MuelleWindow — status clicks skipped"
  Save-Shot "e_status_cluster"
  Save-Shot "e_clock_notifications"
  Save-Shot "e_tray_overflow"
}

# f) Settings -> Dock section, Position control gone
Invoke-Escape
Start-Sleep -Milliseconds 400
Log "second instance opens settings"
Start-Process -FilePath $exe
Start-Sleep -Seconds 4
if (-not (Invoke-UiName "Dock")) {
  $sw = Get-Process SwiftWheel -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
  if ($sw) {
    $hwnd = $sw.MainWindowHandle
    $wr = New-Object DockTestWin+RECT
    if ([DockTestWin]::GetWindowRect($hwnd, [ref]$wr)) {
      Log ("settings hwnd {0},{1} {2}x{3}" -f $wr.Left, $wr.Top, ($wr.Right - $wr.Left), ($wr.Bottom - $wr.Top))
      $navX = $wr.Left + 110
      $dockY = $wr.Top + 300
      Invoke-ClickAt $navX $dockY
    }
  }
}
Start-Sleep -Seconds 1.5
Dump-State "settings-dock"
Save-Shot "f_settings_dock"

Log "waiting for ffmpeg"
try { Wait-Process -Id $ffmpeg.Id -Timeout 40 -ErrorAction SilentlyContinue } catch { }
if (-not $ffmpeg.HasExited) {
  Log "ffmpeg still running — stopping"
  Stop-Process -Id $ffmpeg.Id -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 1
Log "done"
exit 0
