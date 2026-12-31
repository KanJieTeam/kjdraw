# Local build and isolated self-test only. No registration or file associations.
$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$bin = Join-Path $PSScriptRoot 'bin'
New-Item -ItemType Directory -Path $bin -Force | Out-Null
$dll = Join-Path $bin 'KJDraw.Thumbnail.dll'
$test = Join-Path $bin 'ThumbnailSelfTest.exe'
& $compiler /nologo /optimize+ /platform:x64 /target:library /reference:System.Drawing.dll "/out:$dll" (Join-Path $PSScriptRoot 'DxfThumbnail.cs')
if ($LASTEXITCODE) { throw 'Thumbnail handler did not compile' }
& $compiler /nologo /optimize+ /platform:x64 /target:exe /reference:System.Drawing.dll "/reference:$dll" "/out:$test" (Join-Path $PSScriptRoot 'SelfTest.cs')
if ($LASTEXITCODE) { throw 'Thumbnail test did not compile' }
& $test
if ($LASTEXITCODE) { throw 'Thumbnail tests failed' }

$setup = Join-Path $bin 'ThumbnailSetup.exe'
# Keep the registered activation probe away from the build's DLL. CLR lookup
# must resolve the copy installed via CodeBase, not a DLL next to the probe.
$probeDirectory = Join-Path $bin 'probe'
New-Item -ItemType Directory -Path $probeDirectory -Force | Out-Null
$probe = Join-Path $probeDirectory 'ThumbnailActivationTest.exe'
$setupTest = Join-Path $bin 'SetupSelfTest.exe'
$setupSource = Join-Path $PSScriptRoot 'Setup.cs'
& $compiler /nologo /optimize+ /platform:x64 /target:exe /define:REGISTERED /reference:System.Drawing.dll "/out:$probe" (Join-Path $PSScriptRoot 'SelfTest.cs')
if ($LASTEXITCODE) { throw 'Activation probe did not compile' }
& $compiler /nologo /optimize+ /platform:x64 /target:exe "/out:$setup" $setupSource
if ($LASTEXITCODE) { throw 'Thumbnail setup did not compile' }
& $compiler /nologo /optimize+ /platform:x64 /target:exe /main:KJDraw.Thumbnail.Setup.SetupSelfTest "/out:$setupTest" $setupSource (Join-Path $PSScriptRoot 'SetupSelfTest.cs')
if ($LASTEXITCODE) { throw 'Setup tests did not compile' }
& $setupTest
if ($LASTEXITCODE) { throw 'Setup tests failed' }
