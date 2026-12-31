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
