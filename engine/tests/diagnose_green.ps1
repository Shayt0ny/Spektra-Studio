param([string]$BuildRoot='build/beta', [string]$OutputDirectory='output/5219-neutral-check')
$ErrorActionPreference='Stop'
$repo=Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$build=if([IO.Path]::IsPathRooted($BuildRoot)){$BuildRoot}else{Join-Path $repo $BuildRoot}
$out=if([IO.Path]::IsPathRooted($OutputDirectory)){$OutputDirectory}else{Join-Path $repo $OutputDirectory}
New-Item -ItemType Directory -Force $out|Out-Null
$driver=Join-Path $build 'engine/spk_render_fixture.exe'
$resources=Join-Path $build 'engine/resources'
$patches=@(@(.18,.18,.18),@(0,1,0),@(.01,.5,.01),@(.05,.2,.05),@(.1,.18,.1),@(1,0,0),@(0,0,1))
$writer=[IO.BinaryWriter]::new([IO.File]::Create((Join-Path $out 'colors.f32')))
try{for($y=0;$y -lt 32;$y++){for($x=0;$x -lt 224;$x++){foreach($v in $patches[[int][Math]::Floor($x/32)]){$writer.Write([single]$v)}}}}finally{$writer.Dispose()}
$rows=[Collections.Generic.List[byte[]]]::new();$results=@()
foreach($mode in @('print','balanced','D65')){
  $p=@{film_stock='kodak_vision3_500t';print_stock='kodak_2383';input_color_space='sRGB';input_cctf_decoding=$false;output_color_space='sRGB';output_cctf_encoding=$true;auto_exposure=$false;grain_active=$false;glare_active=$false;halation_active=$false;dir_couplers_active=$true;product_defaults=$true}
  if($mode -ne 'print'){$p.divere_inversion=$true;$p.film_input_illuminant=$mode}
  $paramFile=Join-Path $out "diagnostic-$mode.json"
  [IO.File]::WriteAllText($paramFile,($p|ConvertTo-Json -Compress))
  $priorDump=$env:SPEKTRAFILM_STAGE_DUMP_DIR
  try{
    $env:SPEKTRAFILM_STAGE_DUMP_DIR=Join-Path $out "stages-final-$mode"
    & $driver $resources (Join-Path $out 'colors.f32') 224 32 $paramFile (Join-Path $out "diagnostic-$mode.rgba16") (Join-Path $out "diagnostic-$mode-report.json") 2>$null|Out-Null
    if($LASTEXITCODE){throw "Renderer failed for $mode"}
  }finally{$env:SPEKTRAFILM_STAGE_DUMP_DIR=$priorDump}
  $b=[IO.File]::ReadAllBytes((Join-Path $out "diagnostic-$mode.rgba16"));$rows.Add($b)
  $values=for($i=0;$i -lt 7;$i++){$rgb=for($c=0;$c -lt 3;$c++){[Math]::Round([BitConverter]::ToUInt16($b,(16*224+32*$i+16)*8+2*$c)/65535,6)};@{patch=$i;rgb=$rgb}}
  $results+=@{mode=$mode;values=$values}
}
$results|ConvertTo-Json -Depth 6|Set-Content (Join-Path $out 'green-results.json')
Add-Type -AssemblyName System.Drawing
$bmp=[Drawing.Bitmap]::new(1130,600);$g=[Drawing.Graphics]::FromImage($bmp)
$font=[Drawing.Font]::new('Segoe UI',13);$small=[Drawing.Font]::new('Segoe UI',10)
try{
  $g.Clear([Drawing.Color]::FromArgb(24,26,30));$white=[Drawing.Brushes]::White
  $g.DrawString('5219: synthetic green / saturation comparison',$font,$white,24,18)
  $labels=@('Neutral gray','Pure green','Bright green','Mid green','Muted green','Red','Blue')
  $names=@('Input sRGB','5219 + 2383','Density scan','D65 reconstruction')
  for($c=0;$c -lt 7;$c++){$g.DrawString($labels[$c],$small,$white,230+125*$c,59)}
  for($r=0;$r -lt 4;$r++){
    $g.DrawString($names[$r],$font,$white,24,120+108*$r)
    for($c=0;$c -lt 7;$c++){
      $rgb=for($j=0;$j -lt 3;$j++){
        if($r -eq 0){[double]$v=$patches[$c][$j];$v=if($v -le .0031308){12.92*$v}else{1.055*[Math]::Pow($v,1/2.4)-.055}}
        else{[double]$v=[BitConverter]::ToUInt16($rows[$r-1],(16*224+32*$c+16)*8+2*$j)/65535}
        [int][Math]::Round(255*[Math]::Min([double]1,[Math]::Max([double]0,$v)))
      }
      $brush=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb($rgb[0],$rgb[1],$rgb[2]))
      try{$g.FillRectangle($brush,230+125*$c,90+108*$r,110,84)}finally{$brush.Dispose()}
    }
  }
  $g.DrawString('Synthetic inputs only. Grain / glare / halation / auto-exposure off. No real-film accuracy claim.',$small,[Drawing.Brushes]::LightGray,24,552)
  $bmp.Save((Join-Path $out 'green-comparison.png'),[Drawing.Imaging.ImageFormat]::Png)
}finally{$g.Dispose();$bmp.Dispose();$font.Dispose();$small.Dispose()}
$green=[Drawing.Bitmap]::new(512,512);$g=[Drawing.Graphics]::FromImage($green)
try{$g.Clear([Drawing.Color]::FromArgb(0,255,0));$green.Save((Join-Path $out 'pure-green.png'),[Drawing.Imaging.ImageFormat]::Png)}finally{$g.Dispose();$green.Dispose()}
Write-Output "Synthetic comparison, pure green and stage files: $out"
