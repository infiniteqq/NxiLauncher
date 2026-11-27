# Runs window-helper.cs for the launcher. It reads one command per line, answers each with the same
# number, writes "event home" for the controller's Home button, and ends when its input is closed.
#   <number> foreground          -> <number> <handle> <left> <top> <right> <bottom>
#   <number> focus <handle>      -> <number> True|False
#   <number> fill <process>      -> <number> none|waiting|filled|full
#   <number> volume up|down|mute -> <number> True|False
#   <number> pads                -> <number> none|<vendor:product>,...
$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'window-helper.cs') -ReferencedAssemblies 'System.Windows.Forms'
[NxiWindows]::SetAware()
[Console]::Out.WriteLine('ready')
[NxiPads]::Start()
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $parts = $line.Trim().Split(' ')
  try {
    $answer = switch ($parts[1]) {
      'foreground' { [NxiWindows]::Foreground() }
      'focus' { [NxiWindows]::Focus([IntPtr][long]$parts[2]) }
      'fill' { [NxiWindows]::Fill([int]$parts[2]) }
      'volume' { [NxiWindows]::Volume($parts[2]) }
      'pads' { [NxiPads]::List() }
      default { 'error' }
    }
    [Console]::Out.WriteLine("$($parts[0]) $answer")
  } catch {
    [Console]::Out.WriteLine("$($parts[0]) error")
  }
}
