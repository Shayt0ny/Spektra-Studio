param([string]$Destination='', [switch]$Download)
$ErrorActionPreference='Stop'
$repoRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$cache=Join-Path $repoRoot 'build/deps'
$source=Join-Path $cache 'mesa-cpu-26.2.6'
if(!$Destination){$Destination=Join-Path $repoRoot 'build/beta/engine/host/cpu'}
$Destination=[IO.Path]::GetFullPath($Destination)
$packages=@(
 @{name='mesa3d-26.2.6-release-mingw.7z';url='https://github.com/pal1000/mesa-dist-win/releases/download/26.2.6/mesa3d-26.2.6-release-mingw.7z';sha='da0f71d9181b672c1918f3c342f11118c687f6059a46b16502845160733cc388';files=@('x64/vulkan_lvp.dll','x64/lvp_icd.x86_64.json')},
 @{name='mingw-w64-ucrt-x86_64-zlib-1.3.2-3-any.pkg.tar.zst';url='https://repo.msys2.org/mingw/ucrt64/mingw-w64-ucrt-x86_64-zlib-1.3.2-3-any.pkg.tar.zst';sha='130e6ef04c654fc2150a177600aa5ed0035087665a893479d2c85ba7485d5704';files=@('ucrt64/bin/zlib1.dll','ucrt64/share/licenses/zlib/LICENSE')},
 @{name='mingw-w64-ucrt-x86_64-zstd-1.5.7-2-any.pkg.tar.zst';url='https://repo.msys2.org/mingw/ucrt64/mingw-w64-ucrt-x86_64-zstd-1.5.7-2-any.pkg.tar.zst';sha='dbdb8427280046a2b41697780aa4c52983b708082b0da4755951dc3bea96ca89';files=@('ucrt64/bin/libzstd.dll','ucrt64/share/licenses/zstd/LICENSE')}
)
New-Item -ItemType Directory -Force -Path $cache,$source,$Destination,(Join-Path $Destination 'licenses') | Out-Null
foreach($pkg in $packages){
 $archive=Join-Path $cache $pkg.name
 if(!(Test-Path -LiteralPath $archive)){
  if(!$Download){throw ('Missing '+$pkg.name+'; rerun with -Download')}
  Invoke-WebRequest -Uri $pkg.url -OutFile $archive
 }
 if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $pkg.sha){throw ('Hash mismatch: '+$pkg.name)}
 & tar -xf $archive -C $source @($pkg.files)
 if($LASTEXITCODE -ne 0){throw ('Could not extract '+$pkg.name)}
}
$runtime=@(@('x64/vulkan_lvp.dll','vulkan_lvp.dll'),@('x64/lvp_icd.x86_64.json','lvp_icd.x86_64.json'),@('ucrt64/bin/zlib1.dll','zlib1.dll'),@('ucrt64/bin/libzstd.dll','libzstd.dll'))
foreach($file in $runtime){Copy-Item -LiteralPath (Join-Path $source $file[0]) -Destination (Join-Path $Destination $file[1]) -Force}
Copy-Item -LiteralPath (Join-Path $source 'ucrt64/share/licenses/zlib/LICENSE') -Destination (Join-Path $Destination 'licenses/zlib-LICENSE.txt') -Force
Copy-Item -LiteralPath (Join-Path $source 'ucrt64/share/licenses/zstd/LICENSE') -Destination (Join-Path $Destination 'licenses/zstd-LICENSE.txt') -Force
foreach($name in @('Mesa-CPU-NOTICE.txt','Mesa-source-notices.txt','LLVM-CPU-LICENSE.txt')){
 $license=Join-Path $repoRoot ('engine/third_party/'+$name)
 if(!(Test-Path -LiteralPath $license)){throw ('Missing licence: '+$name)}
 Copy-Item -LiteralPath $license -Destination (Join-Path $Destination ('licenses/'+$name)) -Force
}
$hashes=@{}
foreach($file in $runtime){$hashes[$file[1]]=(Get-FileHash -LiteralPath (Join-Path $Destination $file[1]) -Algorithm SHA256).Hash.ToLowerInvariant()}
@{version=1;renderer='Mesa Lavapipe 26.2.6 / LLVM 23.1.4';precision='float32 physical kernels; float64 final CPU colour';files=$hashes;packages=$packages|Select-Object name,url,sha} | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $Destination 'manifest.json') -Encoding utf8
Write-Output ('CPU renderer staged at '+$Destination)
