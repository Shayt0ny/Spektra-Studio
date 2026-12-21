#requires -Version 7.2
<#
Create a NEW ad-hoc portable ZIP, current-source ZIP, per-file hashes and report.
Never overwrites/deletes old artifacts; no publishing or GUI/native compilation.
The bundled CLI is built from this checkout with the pinned Node runtime.

ValidationReport is JSON with application_identifier='app.spektralab.desktop',
app_exe_sha256=<SHA256 of AppExe>, ready_to_package=true, plus actual check results.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$AppExe,
    [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]{2,110}$')][string]$OutputName,
    [Parameter(Mandatory)][string]$ValidationReport,
    [string]$NativeBuildDirectory,
    [string]$ReleaseNotes
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
if (!$NativeBuildDirectory) { $NativeBuildDirectory = Join-Path $repo 'build/fix' }
$nativeBuild = [IO.Path]::GetFullPath($NativeBuildDirectory)
if (!$ReleaseNotes) { $ReleaseNotes = Join-Path $repo 'WINDOWS_STUDIO_1.1.1.md' }
$releaseNotesPath = (Get-Item -LiteralPath $ReleaseNotes -ErrorAction Stop).FullName
$utf8 = [Text.UTF8Encoding]::new($false)
$app = (Get-Item -LiteralPath $AppExe -ErrorAction Stop).FullName
$validationPath = (Get-Item -LiteralPath $ValidationReport -ErrorAction Stop).FullName
$outputRoot = Join-Path $repo 'output'
$portable = Join-Path $outputRoot $OutputName
$portableZip = Join-Path $outputRoot "$OutputName.zip"
$sourceZip = Join-Path $outputRoot "$OutputName-Source.zip"
$releaseSums = Join-Path $outputRoot "$OutputName-SHA256SUMS.txt"
$packageReport = Join-Path $outputRoot "$OutputName-package-report.json"
$baseIdentifier = 'app.spektralab.desktop'
$nodeExpected = '3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237'
$nodeRuntime = Join-Path $repo 'build/deps/node-v24.19.0-win-x64.exe'
$hostExe = Join-Path $nativeBuild 'engine/host/spektralab-host.exe'
$rawDecoder = Join-Path $nativeBuild 'engine/host/spektralab-raw-candidate.dll'
$resources = Join-Path $nativeBuild 'engine/resources'
$loader = Join-Path (Split-Path -Parent $app) 'WebView2Loader.dll'
$objdump = Join-Path $repo 'build/deps/w64devkit/bin/objdump.exe'
$origins = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)

function Sha([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function Write-Text([string]$Path, [string]$Text) { [IO.File]::WriteAllText($Path, $Text, $utf8) }
function Under([string]$Root, [string]$Path) {
    $prefix=[IO.Path]::GetFullPath($Root).TrimEnd([char[]]@('\','/'))+[IO.Path]::DirectorySeparatorChar
    return [IO.Path]::GetFullPath($Path).StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)
}
function No-Reparse([string]$Root, [string]$Path) {
    if (!(Under $Root $Path)) { throw "Path escaped its declared root: $Path" }
    $cursor=[IO.Path]::GetFullPath($Path)
    $limit=[IO.Path]::GetFullPath($Root).TrimEnd([char[]]@('\','/'))
    while ($cursor -ne $limit) {
        if ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Refusing symlink/junction input: $cursor" }
        $cursor=[IO.Path]::GetDirectoryName($cursor)
    }
}
function Origin-Label([string]$Path) {
    if (Under $repo $Path) { return [IO.Path]::GetRelativePath($repo,$Path).Replace('\','/') }
    return 'validated-input/'+[IO.Path]::GetFileName($Path)
}
function Copy-Verified([string]$Source, [string]$Relative) {
    $target=[IO.Path]::GetFullPath((Join-Path $portable $Relative))
    if (!(Under $portable $target)) { throw "Package destination escaped: $Relative" }
    $sourceHash=Sha $Source
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
    # Overlays occur only inside this new invocation's folder. Existing release
    # paths were rejected before that folder was created.
    [IO.File]::Copy($Source,$target,$true)
    if ((Sha $target) -ne $sourceHash) { throw "Copy hash mismatch: $Relative" }
    $origins[$Relative.Replace('\','/')]=[ordered]@{source=(Origin-Label $Source);sha256=$sourceHash;bytes=(Get-Item -LiteralPath $target).Length}
}
function Copy-Tree([string]$Source, [string]$Relative) {
    foreach ($file in Get-ChildItem -LiteralPath $Source -Recurse -File -Force) {
        No-Reparse $Source $file.FullName
        Copy-Verified $file.FullName ($Relative.TrimEnd('/')+'/'+[IO.Path]::GetRelativePath($Source,$file.FullName).Replace('\','/'))
    }
}
function Tool([string]$Executable, [string[]]$Arguments, [hashtable]$Environment=@{}) {
    $start=[Diagnostics.ProcessStartInfo]::new()
    $start.FileName=$Executable;$start.WorkingDirectory=$repo
    $start.UseShellExecute=$false;$start.CreateNoWindow=$true
    $start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true
    $start.StandardOutputEncoding=$utf8;$start.StandardErrorEncoding=$utf8
    foreach ($arg in $Arguments) { $start.ArgumentList.Add($arg) }
    foreach ($key in $Environment.Keys) { $start.Environment[$key]=[string]$Environment[$key] }
    $process=[Diagnostics.Process]::new();$process.StartInfo=$start
    try {
        if (!$process.Start()) { throw "Cannot start $Executable" }
        $stdout=$process.StandardOutput.ReadToEndAsync();$stderr=$process.StandardError.ReadToEndAsync()
        $process.WaitForExit()
        $out=$stdout.GetAwaiter().GetResult();$err=$stderr.GetAwaiter().GetResult()
        if ($process.ExitCode -ne 0) { throw "$Executable failed ($($process.ExitCode))`n$err`n$out" }
        return $out
    } finally { $process.Dispose() }
}
function Source-Allowed([string]$Relative) {
    if (!$Relative -or $Relative -match '[\x00-\x1f]' -or $Relative.StartsWith('/') -or $Relative -match '(^|/)\.\.(/|$)') { return $false }
    # A second gate catches old tracked outputs and machine-local files.
    if ($Relative -match '(?i)(^|/)(build|output|dist|node_modules|\.git|\.cache|\.codex|\.agents|\.aws|\.pnpm-store|target|release|test-results|playwright-report|__pycache__|\.venv|venv|personalphotos|personal-photos|Test_image)(/|$)') { return $false }
    if ($Relative -match '(?i)(^|/)(tests/baseline|legacytests/baseline)(/|$)|^desktop/(public/assets|src-tauri/(gen|binaries|host-staging))(/|$)') { return $false }
    if ($Relative -match '(?i)(^|/)\.env($|\.)|\.(pem|pfx|p12|key)$') { return $false }
    if ($Relative -match '(?i)\.(arw|nef|nrw|cr2|cr3|crw|srf|sr2|raf|dng|orf|rw2|pef|srw|3fr|iiq|erf|kdc|mos|mrw|x3f|raw|tif|tiff|heic|heif|exr)$') { return $false }
    if ($Relative -match '(?i)\.(exe|dll|obj|o|a|lib|so|dylib|pdb|spv|metallib|pyc|pyo|zip|7z|msi|dmg|tgz|gz|xz|log)$') { return $false }
    if ($Relative -match '(?i)\.(png|jpe?g|webp|avif|gif|bmp)$' -and $Relative -notmatch '^(screenshots/|desktop/(docs/|src-tauri/icons/)|modern_UI/|engine/resources(_product|_research)?/)') { return $false }
    return $true
}
function Hash-Stream([IO.Stream]$Stream) {
    $algorithm=[Security.Cryptography.SHA256]::Create()
    try { [Convert]::ToHexString($algorithm.ComputeHash($Stream)).ToLowerInvariant() } finally { $algorithm.Dispose() }
}
function Add-Zip-Text([IO.Compression.ZipArchive]$Archive,[string]$Name,[string]$Text) {
    $entry=$Archive.CreateEntry($Name,[IO.Compression.CompressionLevel]::Optimal);$stream=$entry.Open()
    try { $data=$utf8.GetBytes($Text);$stream.Write($data,0,$data.Length) } finally { $stream.Dispose() }
}
function Verify-Zip([string]$ZipPath,[Collections.Generic.Dictionary[string,string]]$Expected) {
    $zip=[IO.Compression.ZipFile]::OpenRead($ZipPath)
    $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    try {
        foreach ($entry in $zip.Entries) {
            if ($entry.FullName.EndsWith('/')) { continue }
            if (!$seen.Add($entry.FullName) -or !$Expected.ContainsKey($entry.FullName)) { throw "Unexpected/duplicate ZIP member: $($entry.FullName)" }
            if ($entry.FullName -match '(^|/)\.\.(/|$)|^[\/]' -or $entry.FullName.Contains('\')) { throw "Unsafe ZIP member: $($entry.FullName)" }
            $stream=$entry.Open()
            try { $actual=Hash-Stream $stream } finally { $stream.Dispose() }
            if ($actual -ne $Expected[$entry.FullName]) { throw "ZIP member hash mismatch: $($entry.FullName)" }
        }
        if ($seen.Count -ne $Expected.Count) { throw "ZIP is missing members: $ZipPath" }
    } finally { $zip.Dispose() }
    return $seen.Count
}

# Preflight checks run before creating anything under the shared output folder.
foreach ($path in @($portable,$portableZip,$sourceZip,$releaseSums,$packageReport)) {
    if (Test-Path -LiteralPath $path) { throw "Refusing to replace an existing artifact: $path. Choose a new OutputName." }
}
foreach ($path in @($app,$validationPath,$hostExe,$rawDecoder,$loader,$nodeRuntime,$objdump,(Join-Path $resources 'io/sRGB.icc'),(Join-Path $resources 'spektrafilm_constants.bin'),(Join-Path $repo 'license/LICENSE'))) {
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing package input: $path" }
}
foreach ($path in @($resources,(Join-Path $resources 'vulkan'),(Join-Path $nativeBuild 'engine/host/third-party/codecs'),(Join-Path $nativeBuild 'engine/host/third-party/input-codecs'),(Join-Path $nativeBuild 'engine/host/third-party/lens'))) {
    if (!(Test-Path -LiteralPath $path -PathType Container)) { throw "Missing package directory: $path" }
}
$validation=Get-Content -LiteralPath $validationPath -Raw | ConvertFrom-Json -AsHashtable
if ($validation.application_identifier -ne $baseIdentifier -or $validation.ready_to_package -ne $true) { throw 'Validation must identify the final app.spektralab.desktop build and authorize packaging.' }
$appHash=Sha $app
if ($validation.app_exe_sha256 -notmatch '^[0-9a-fA-F]{64}$' -or $validation.app_exe_sha256.ToLowerInvariant() -ne $appHash) { throw 'Validation report belongs to a different executable.' }
if ($validation.host_exe_sha256 -ne (Sha $hostExe) -or $validation.raw_candidate_sha256 -ne (Sha $rawDecoder)) { throw 'Validated native host or RAW decoder differs from the package input.' }
$config=Get-Content -LiteralPath (Join-Path $repo 'desktop/src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json
if ($config.identifier -ne $baseIdentifier) { throw 'Repository app identifier is not the production base identifier.' }
if ($validation.version -ne $config.version) { throw 'Validation version differs from the application metadata.' }
$package=Get-Content -LiteralPath (Join-Path $repo 'desktop/package.json') -Raw | ConvertFrom-Json
$cargoText=Get-Content -LiteralPath (Join-Path $repo 'desktop/src-tauri/Cargo.toml') -Raw
if ($package.version -ne $config.version -or $cargoText -notmatch ('(?m)^version = "'+[regex]::Escape($config.version)+'"\r?$')) { throw 'Frontend, Rust and application release versions disagree.' }
$appText=[Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($app))
if (!$appText.Contains('app.spektralab.desktopmainindex.html')) { throw 'App binary does not carry the production identifier; refusing an isolated validation build.' }
$cmake=Get-Content -LiteralPath (Join-Path $nativeBuild 'CMakeCache.txt') -Raw
foreach ($option in @('SPEKTRALAB_EXPERIMENTAL_CPU_PRINT_LUT65','SPEKTRALAB_EXPERIMENTAL_5219')) {
    if ($cmake -notmatch "(?m)^${option}:BOOL=OFF\r?$") { throw "Production native package requires $option=OFF." }
}
if ((Sha $nodeRuntime) -ne $nodeExpected) { throw 'Node does not match the published v24.19.0 win-x64 SHA256.' }
if ((Sha (Join-Path $resources 'io/sRGB.icc')) -ne 'f869f25625302eef46cd74fe56ec11adbfa7cf20db6f70b8efdddcbeec4323a0') { throw 'The sRGB profile differs from its recorded resource hash.' }
$spv=@(Get-ChildItem -LiteralPath (Join-Path $resources 'vulkan') -File -Filter '*.spv')
if ($spv.Count -lt 40) { throw 'The Vulkan shader set is incomplete.' }
$git=(Get-Command git.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$gitRoot=(Tool $git @('rev-parse','--show-toplevel')).Trim()
if ([IO.Path]::GetFullPath($gitRoot) -ne $repo) { throw 'Script is not inside the expected repository root.' }
$gitHead=(Tool $git @('rev-parse','HEAD')).Trim()
$candidateText=Tool $git @('-c','core.quotepath=false','ls-files','--cached','--others','--exclude-standard','-z')
$sourceFiles=[Collections.Generic.SortedDictionary[string,string]]::new([StringComparer]::Ordinal)
foreach ($relative in $candidateText.Split([char]0,[StringSplitOptions]::RemoveEmptyEntries)) {
    $relative=$relative.Replace('\','/')
    if (!(Source-Allowed $relative)) { continue }
    $full=[IO.Path]::GetFullPath((Join-Path $repo $relative))
    if (!(Under $repo $full)) { throw "Source entry escaped the repository: $relative" }
    # A tracked deletion is an old index entry, not current source.
    if (!(Test-Path -LiteralPath $full -PathType Leaf)) { continue }
    No-Reparse $repo $full
    $sourceFiles[$relative]=$full
}
foreach ($required in @('AGENTS.md','CMakeLists.txt','desktop/package.json','desktop/package-lock.json','desktop/src-tauri/Cargo.toml','desktop/src-tauri/Cargo.lock','desktop/src/windows/RendererChoice.tsx','desktop/src/host/renderSeed.ts','desktop/src/shared/paperGrades.ts','desktop/src/state/newPhotoDefaults.ts','engine/src/gpu/cpu64_gpu.cpp','engine/src/pipeline/pipeline.cpp','engine/resources_product/paper_grades.json','engine/resources_research/catalog.json','engine/resources/spektrafilm_constants.bin','modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json','license/LICENSE')) {
    if (!$sourceFiles.ContainsKey($required)) { throw "Corresponding source is missing: $required" }
}
foreach ($required in @('desktop/scripts/package-portable.ps1','desktop/src/state/session-cancellation.test.ts','desktop/src/panels/RawGestureUndo.test.tsx','desktop/tests/e2e/raw-gesture.spec.ts','engine/cmake/CanonColorData.cmake','engine/tests/host_view_cancel.py','engine/tests/gpu_vulkan_device_lost.cpp','engine/src/pipeline/view.hpp','WINDOWS_STUDIO_1.1.1.md','WINDOWS_UPSTREAM_INTEGRATION_20261111.md','SPEKTRALIONKK_OPTIONS_20261111.md')) {
    if (!$sourceFiles.ContainsKey($required)) { throw "Current release source is missing: $required" }
}
foreach ($required in @('desktop/src/shared/params.ts','desktop/src/shared/paperDevelopment.test.ts','desktop/src/panels/LeftRail.paperDevelopment.test.tsx','desktop/tests/e2e/paper-adjustments.spec.ts','engine/tests/gpu_vulkan_paper_morph.cpp','engine/tests/host_paper_morph.py','API-SPEC-callable-render-service.md')) {
    if (!$sourceFiles.ContainsKey($required)) { throw "Paper development source is missing: $required" }
}
$sourceBytes=($sourceFiles.Values | ForEach-Object { (Get-Item -LiteralPath $_).Length } | Measure-Object -Sum).Sum

[IO.Directory]::CreateDirectory($portable) | Out-Null
Copy-Verified $app 'Spektra Studio.exe'
Copy-Verified $loader 'WebView2Loader.dll'
Copy-Verified $hostExe 'spektralab-host.exe'
Copy-Verified $rawDecoder 'spektralab-raw-candidate.dll'
Copy-Tree $resources 'host/engine'
Copy-Tree (Join-Path $repo 'modern_UI/Spektrafilm/Spektrafilm/Resources/Licenses') 'host/licenses'
Copy-Verified (Join-Path $repo 'license/LICENSE') 'LICENSE.txt'
Copy-Verified (Join-Path $repo 'license/LICENSE') 'host/licenses/SpektraLab-GPL-3.0.txt'
Copy-Verified (Join-Path $repo 'license/SPEKTRAFILM_LICENSE.txt') 'host/licenses/spektrafilm-LICENSE.txt'
Copy-Verified (Join-Path $repo 'license/Photo-All-NOTICE.txt') 'host/licenses/Photo-All-NOTICE.txt'
foreach ($pair in @(@('engine/resources_product/NOTICE.md','Product-profiles-NOTICE.md'),@('engine/resources_product/Upstream-profiles-20261122-NOTICE.md','Upstream-profiles-20261122-NOTICE.md'),@('engine/resources_research/NOTICE.md','Research-materials-NOTICE.md'))) {
    Copy-Verified (Join-Path $repo $pair[0]) ('host/licenses/'+$pair[1])
    Copy-Verified (Join-Path $repo $pair[0]) ('host/engine/'+$pair[1])
}
foreach ($pair in @(@('engine/resources_product/fonts/LICENSE','Imprint-fonts-LICENSE.txt'),@('engine/resources_product/fonts/DejaVu-LICENSE','Imprint-mono-font-DejaVu-LICENSE.txt'),@('engine/third_party/stb/LICENSE','stb-LICENSE.txt'),@('engine/third_party/volk/LICENSE.md','volk-LICENSE.txt'),@('engine/third_party/RawTherapee-NOTICE.txt','RawTherapee-NOTICE.txt'),@('engine/third_party/nikon_he/NOTICE.txt','Nikon-HE-NOTICE.txt'),@('build/deps/LibRaw-0.22.2/LICENSE.LGPL','LibRaw-LGPL-2.1.txt'),@('build/deps/LibRaw-0.22.2/COPYRIGHT','LibRaw-COPYRIGHT.txt'),@('build/deps/Vulkan-Headers/LICENSE.md','Vulkan-Headers-LICENSE.txt'))) {
    Copy-Verified (Join-Path $repo $pair[0]) ('host/licenses/'+$pair[1])
}
foreach ($kind in @('codecs','input-codecs','lens')) { Copy-Tree (Join-Path $nativeBuild "engine/host/third-party/$kind") "host/licenses/$kind" }
Copy-Verified $releaseNotesPath '更新说明.md'
Copy-Verified (Join-Path $repo 'AUTHORS_WINDOWS.md') 'AUTHORS_WINDOWS.md'
foreach ($tree in @('engine/resources','engine/resources_product/profiles','engine/resources_research/profiles')) {
    $root=Join-Path $repo $tree
    foreach ($file in Get-ChildItem -LiteralPath $root -Recurse -File) {
        if ($file.Extension -eq '.metallib') { continue }
        $relative=[IO.Path]::GetRelativePath($root,$file.FullName).Replace('\','/')
        if ($tree -ne 'engine/resources') { $relative='profiles/'+$relative }
        $staged=Join-Path $portable ('host/engine/'+$relative)
        if (!(Test-Path -LiteralPath $staged -PathType Leaf) -or (Sha $staged) -ne (Sha $file.FullName)) { throw "Built resource differs from current corresponding source: $tree/$relative" }
    }
}
if ((Sha (Join-Path $portable 'host/engine/paper_grades.json')) -ne (Sha (Join-Path $repo 'engine/resources_product/paper_grades.json'))) { throw 'The packaged contrast-grade table is stale.' }

$agentOutput=Tool $nodeRuntime @((Join-Path $repo 'desktop/scripts/build-agent.mjs'),$portable,'--runtime','--target=win32') @{SPEKTRALAB_NODE_RUNTIME=$nodeRuntime}
Write-Host $agentOutput.Trim()
if ((Sha (Join-Path $portable 'agents/node.exe')) -ne $nodeExpected) { throw 'Staged CLI runtime hash mismatch.' }
$runtime=Get-Content -LiteralPath (Join-Path $portable 'agents/runtime.json') -Raw | ConvertFrom-Json
if ($runtime.node -ne 'v24.19.0' -or $runtime.platform -ne 'win32' -or $runtime.arch -ne 'x64' -or $runtime.binary_sha256 -ne $nodeExpected) { throw 'CLI runtime manifest mismatch.' }
if ((Sha (Join-Path $portable 'agents/NODE-LICENSE.txt')) -ne $runtime.license_sha256) { throw 'Staged Node licence hash mismatch.' }
$cliHelp=Tool (Join-Path $portable 'agents/node.exe') @((Join-Path $portable 'agents/agent.mjs'),'--help')
if (!$cliHelp.Contains('Spektra Studio CLI:')) { throw 'The bundled CLI does not start.' }
Copy-Verified $validationPath 'VALIDATION.json'

# Refuse unshipped GNU/codec DLL dependencies accidentally found on a dev PATH.
$imports=[ordered]@{}
$system32=Join-Path $env:SystemRoot 'System32'
foreach ($pe in Get-ChildItem -LiteralPath $portable -Recurse -File | Where-Object {$_.Extension -in '.exe','.dll'}) {
    $text=Tool $objdump @('-p',$pe.FullName)
    $dlls=@([regex]::Matches($text,'(?im)^\s*DLL Name:\s*([^\r\n]+)') | ForEach-Object {$_.Groups[1].Value.Trim()} | Sort-Object -Unique)
    if (!$dlls.Count) { throw "Cannot read PE imports: $($pe.Name)" }
    foreach ($dll in $dlls) {
        if ($dll -match '(?i)^(api-ms-win-|ext-ms-win-)') { continue }
        if (Test-Path -LiteralPath (Join-Path $system32 $dll) -PathType Leaf) { continue }
        if (Test-Path -LiteralPath (Join-Path (Split-Path -Parent $pe.FullName) $dll) -PathType Leaf) { continue }
        throw "Unshipped non-system dependency: $($pe.Name) -> $dll"
    }
    $imports[[IO.Path]::GetRelativePath($portable,$pe.FullName).Replace('\','/')]=$dlls
}
foreach ($file in Get-ChildItem -LiteralPath $portable -Recurse -File) {
    if ($file.Extension -match '(?i)^\.(arw|nef|nrw|cr2|cr3|raf|dng|raw|tif|tiff|py|pyc|pyo)$' -or $file.Name -match '(?i)^(python.*\.(exe|dll)|vulkan_lvp\.dll|libvulkan.*\.dll)$') { throw "Unexpected photo/unused runtime in portable package: $($file.FullName)" }
}
Write-Text (Join-Path $portable 'host/licenses/README.txt') @'
Spektra Studio and native engine: GNU GPL-3.0-or-later (SpektraLab-GPL-3.0.txt).
The accompanying Source ZIP contains the current application/engine sources;
RELEASE_INFO and FILES.sha256 identify the actual archived source bytes.
Pinned external dependency source URLs/checksums and build scripts are under
engine/setup-* and engine/cmake/ in that archive. Those dependencies are fetched
from their exact pinned upstream sources, not bundled as an offline toolchain.

Profiles/LUT data: CC BY-SA 4.0; see Profiles-and-LUTs-CC-BY-SA-4.0.txt and
Profiles-and-LUTs-CHANGELOG.txt. Product/research notices remain separate;
research materials are provisional studies, not certified reproductions.
LibRaw/candidate RAW module: LGPL; LibRaw, Nikon HE and RawTherapee notices.
stb/volk: MIT. Vulkan-Headers: Apache-2.0 or MIT. Codec/input-codec/lens notices
are in named subdirectories. Imprint fonts retain OFL/DejaVu licence texts.
Node v24.19.0 is for optional CLI/MCP only (agents/NODE-LICENSE.txt).
The GUI/renderer require no Python, NumPy, Node service or Mesa software Vulkan.
CPU is native C++ FP64; GPU is the hardware Vulkan path.
'@
Write-Text (Join-Path $portable '使用说明.md') @'
# Spektra Studio 1.1.1 · Windows x64

解压整个文件夹，运行 **Spektra Studio.exe**，请保留同目录的组件和资源。

每次启动选择 GPU 或 CPU：GPU 速度快，与原版色彩有细微变化；CPU 渲染较慢，
使用原版胶片、印相和扫描管线，以原生双精度计算。预览和导出都使用所选方式，
另一种方式不会同时在后台运行。之后可在“设置 → 渲染”切换，编辑会保留。
GPU 不可用时会显示原因，并切换到原生 CPU。正式 CPU 不启用 65³ 近似表。

RAW 按住拖动或长按方向键时只更新数值，松手／松键后处理最终值一次；HSL、
曲线和色轮不会因为首个变化立即变灰。显影后仍连续预览。新增暗角作用范围、
平均／中位数测光、相纸反差和显影耗竭；保留原默认设置。相纸设置改变印相阶段，
与显影后对比度、黑白相纸级别分别控制。详细改动与验证边界见“更新说明.md”。

R6 III 输入校准与中性点取样、X-E5 稳定解码、过期精化取消、GPU 重置后的错误
处理和输出色域映射已更新。R6 III 矩阵沿用 LibRaw 初步标定，未宣称独立测量。

右键“从软件中移除”仅隐藏软件内照片，保留源文件、已有编辑与拼接配方。
再次明确导入同一照片可恢复显示。CPU/GPU 均保留彩噪修复。

本包不含个人测试照片或测试导出结果。验证记录见 VALIDATION.json；文件校验见
SHA256SUMS.txt，配套源码包见 SOURCE.txt。旧版本包未覆盖。
Windows 需要已安装 Microsoft Edge WebView2 Runtime；GPU 模式还需要可用的
Vulkan 显卡驱动。CPU 模式无需 Vulkan 驱动。可选 CLI：spektralab-cli.cmd --help。
这是本地便携 ZIP，尚未发布到网络，也未创建安装程序。
'@

$release=[ordered]@{
    product='Spektra Studio';version=$config.version;application_identifier=$baseIdentifier
    revision=$OutputName;created_utc=[DateTime]::UtcNow.ToString('o');source_git_head=$gitHead
    source_state='current working tree including untracked non-ignored source; not a clean-commit claim'
    app_exe_sha256=$appHash;host_sha256=(Sha $hostExe);raw_candidate_sha256=(Sha $rawDecoder)
    node_runtime_sha256=$nodeExpected;validation_sha256=(Sha $validationPath)
    renderers=@('hardware GPU FP32','native CPU FP64 original pipeline');concurrent_renderers=$false
    cpu_print_lut65=$false;python_runtime=$false;mesa_runtime=$false
    source_file_count=$sourceFiles.Count;source_bytes=$sourceBytes
    source_collection='git ls-files --cached --others --exclude-standard -z; current existing files only; explicit privacy/build filters'
    validation=$validation;pe_imports=$imports
}
$sourcePrefix="$OutputName-Source/"
$sourceExpected=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
$sourceHashLines=[Collections.Generic.List[string]]::new()
$stream=[IO.File]::Open($sourceZip,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
$zip=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$false)
try {
    foreach ($pair in $sourceFiles.GetEnumerator()) {
        $hash=Sha $pair.Value
        $entry=$zip.CreateEntry($sourcePrefix+$pair.Key,[IO.Compression.CompressionLevel]::Optimal)
        $sourceStream=[IO.File]::OpenRead($pair.Value);$destStream=$entry.Open()
        try {$sourceStream.CopyTo($destStream)} finally {$destStream.Dispose();$sourceStream.Dispose()}
        $sourceExpected[$sourcePrefix+$pair.Key]=$hash
        $sourceHashLines.Add("$hash  $($pair.Key)")
    }
    $sourceInfo=$release | ConvertTo-Json -Depth 30
    Add-Zip-Text $zip ($sourcePrefix+'RELEASE_INFO.json') $sourceInfo
    $sourceInfoHash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($utf8.GetBytes($sourceInfo))).ToLowerInvariant()
    $sourceExpected[$sourcePrefix+'RELEASE_INFO.json']=$sourceInfoHash
    $sourceHashLines.Add("$sourceInfoHash  RELEASE_INFO.json")
    $sourceList=($sourceHashLines -join "`n")+"`n"
    Add-Zip-Text $zip ($sourcePrefix+'FILES.sha256') $sourceList
    $sourceExpected[$sourcePrefix+'FILES.sha256']=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($utf8.GetBytes($sourceList))).ToLowerInvariant()
} finally {$zip.Dispose();$stream.Dispose()}
$sourceMembers=Verify-Zip $sourceZip $sourceExpected
$sourceHash=Sha $sourceZip
Write-Text (Join-Path $portable 'SOURCE.txt') "Corresponding source: $([IO.Path]::GetFileName($sourceZip))`nSHA256: $sourceHash`nGPL-3.0-or-later; data/dependency licences retained in host/licenses.`n"

foreach ($file in Get-ChildItem -LiteralPath $portable -Recurse -File) {
    $relative=[IO.Path]::GetRelativePath($portable,$file.FullName).Replace('\','/');$hash=Sha $file.FullName
    if ($origins.ContainsKey($relative) -and $relative -ne 'host/licenses/README.txt' -and $hash -ne $origins[$relative].sha256) { throw "Staged input changed during assembly: $relative" }
    if (!$origins.ContainsKey($relative) -or $relative -eq 'host/licenses/README.txt') {$origins[$relative]=[ordered]@{source='generated for this release';sha256=$hash;bytes=$file.Length}}
}
$release['input_files']=@($origins.Keys | Sort-Object | ForEach-Object {[ordered]@{path=$_;source=$origins[$_].source;sha256=$origins[$_].sha256;bytes=$origins[$_].bytes}})
$release['source_zip']=[ordered]@{name=[IO.Path]::GetFileName($sourceZip);sha256=$sourceHash;verified_members=$sourceMembers}
Write-Text (Join-Path $portable 'build-manifest.json') ($release | ConvertTo-Json -Depth 40)
$portableExpected=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
$portableHashLines=@(Get-ChildItem -LiteralPath $portable -Recurse -File | Sort-Object FullName | ForEach-Object {
    $relative=[IO.Path]::GetRelativePath($portable,$_.FullName).Replace('\','/');$hash=Sha $_.FullName
    $portableExpected["$OutputName/$relative"]=$hash
    "$hash  $relative"
})
Write-Text (Join-Path $portable 'SHA256SUMS.txt') (($portableHashLines -join "`n")+"`n")
$portableExpected["$OutputName/SHA256SUMS.txt"]=Sha (Join-Path $portable 'SHA256SUMS.txt')
[IO.Compression.ZipFile]::CreateFromDirectory($portable,$portableZip,[IO.Compression.CompressionLevel]::Optimal,$true)
$portableMembers=Verify-Zip $portableZip $portableExpected
$sums=@($portableZip,$sourceZip) | ForEach-Object {(Sha $_)+'  '+[IO.Path]::GetFileName($_)}
Write-Text $releaseSums (($sums -join "`n")+"`n")
$report=[ordered]@{
    status='assembled-and-zip-hashes-verified';app_identifier=$baseIdentifier;app_exe_sha256=$appHash
    portable_directory=$portable;portable_zip=$portableZip;source_zip=$sourceZip;sums=$releaseSums
    portable_members=$portableMembers;source_members=$sourceMembers;source_files=$sourceFiles.Count
    source_sha256=$sourceHash;portable_sha256=(Sha $portableZip);validation_sha256=(Sha $validationPath)
    script_sha256=(Sha $PSCommandPath);executed_gui_checks_by_packager=$false
}
Write-Text $packageReport ($report | ConvertTo-Json -Depth 8)
Write-Output ($report | ConvertTo-Json -Depth 8)
