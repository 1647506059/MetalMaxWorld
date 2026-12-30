# pwsh -File pack.ps1  (PowerShell 7 + System.Drawing on Windows)
# Preserve all six original source rects; put the eight new rows in the two remaining banks.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$base = Join-Path $PSScriptRoot '../monsters_r01_v02'
$catalog = Get-Content -LiteralPath "$base/monsters-r01-v02-metadata.json" -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable
$catalog.id = 'field_monsters_v03'
$catalog.source = 'Original region 01 v02 poses plus wilds.png and scrapyard.png. See prompts.md.'
$catalog.atlas = 'monsters-atlas.png'
$roster = @(
    @('bell_bloom', '烟囱花', 136, 104, 'flower thrust'),
    @('auger_grub', '钻砂蠕虫', 155, 100, 'uncoil and drill'),
    @('barrel_jay', '铳嘴翠鸟', 125, 94, 'raise wing and aim'),
    @('valve_turtle', '汽阀甲龟', 146, 113, 'withdraw and snap'),
    @('oil_walker', '跑腿油罐', 124, 104, 'kick and lean'),
    @('reed_frog', '背筒泽蛙', 146, 102, 'crouch and leap'),
    @('one_mortar', '独响臼炮', 154, 115, 'elevate and recoil'),
    @('magnet_crane', '吸铁吊机', 160, 126, 'swing magnet')
)
$atlas = [Drawing.Bitmap]::new(2048,1120)
$strip = [Drawing.Bitmap]::new(4*176,8*136)
$original = [Drawing.Bitmap]::FromFile("$base/monsters-r01-v02-atlas.png")
$context = [Drawing.Graphics]::FromImage($atlas)
$context.DrawImageUnscaled($original,0,0)
$context.Dispose()
$original.Dispose()
$attackColumns = 0,315,625,925,1254
$attackRows = 0,320,610,930,1254
# Align the two resting poses to the same footprint, at the original combat scale.
$idleWidths = 88,120,91,126,82,98,94,122
$poses = 'idle_00','idle_01','attack_00','attack_01'
foreach ($sheet in 'wilds','scrapyard') {
    $attackSheet = [Drawing.Bitmap]::FromFile("$PSScriptRoot/$sheet.png")
    $idleSheet = [Drawing.Bitmap]::FromFile("$PSScriptRoot/$sheet-idle.png")
    $idleColumns = if ($sheet -eq 'wilds') { 0,444,887 } else { 0,627,1254 }
    $idleRows = if ($sheet -eq 'wilds') { 0,442,887,1330,1774 } else { 0,320,610,930,1254 }
    if ($attackSheet.Width -ne $attackColumns[-1] -or $attackSheet.Height -ne $attackRows[-1] -or
        $idleSheet.Width -ne $idleColumns[-1] -or $idleSheet.Height -ne $idleRows[-1]) { throw "Unexpected size of $sheet" }
    for ($row=0; $row -lt 4; $row++) {
        $i = $row + 4 * [int]($sheet -eq 'scrapyard')
        $id,$name,$limitW,$limitH,$attack = $roster[$i]
        $width = $height = 0
        $slices = foreach ($col in 0..3) {
            if ($col -lt 2) { $source=$idleSheet; $rows=$idleRows; $columns=$idleColumns }
            else { $source=$attackSheet; $rows=$attackRows; $columns=$attackColumns }
            $left=$top=2000
            $right=$bottom=0
            for ($y=$rows[$row]; $y -lt $rows[$row+1]; $y++) {
                for ($x=$columns[$col]; $x -lt $columns[$col+1]; $x++) {
                    if ($source.GetPixel($x,$y).A -lt 128) { continue }
                    if ($x -lt $left) { $left=$x }
                    if ($x -gt $right) { $right=$x }
                    if ($y -lt $top) { $top=$y }
                    if ($y -gt $bottom) { $bottom=$y }
                }
            }
            if ($right -le $left -or $bottom -le $top -or $left -le $columns[$col] -or $right -ge $columns[$col+1]-1 -or $top -le $rows[$row] -or $bottom -ge $rows[$row+1]-1) {
                throw "Check source gutters at $id/$col [$left $top $right $bottom]"
            }
            $w=$right-$left+1
            $h=$bottom-$top+1
            if ($col -ge 2) {
                $width=[Math]::Max($width,$w)
                $height=[Math]::Max($height,$h)
            }
            [Drawing.Rectangle]::new($left,$top,$w,$h)
        }
        # Each sheet uses its own native resolution. Preserve aspect and the same bottom anchor.
        $strikeScale = [Math]::Min(($limitW-4)/$width,($limitH-4)/$height)
        $cw = $limitW
        $ch = $limitH
        $frames = foreach ($col in 0..3) {
            $rect = $slices[$col]
            if ($col -lt 2) {
                $source = $idleSheet
                $scale = $idleWidths[$i]/$rect.Width
            } else {
                $source = $attackSheet
                $scale = $strikeScale
            }
            $w = [int][Math]::Round($rect.Width*$scale)
            $h = [int][Math]::Round($rect.Height*$scale)
            if ($w -gt $cw-4 -or $h -gt $ch-4) {throw "Frame overflows $id/$col ($w,$h)"}
            $ax = [int](1024*[Math]::Floor(($i+6)/7) + $col*256 + [Math]::Floor((256-$cw)/2))
            $ay = [int]((($i+6)%7)*160+152-$ch)
            $dx = [int][Math]::Floor(($cw-$w)/2)
            $dy = $ch-2-$h
            # The fourth frog pose has no foot contact. Raise it within the shared frame.
            if ($id -eq 'reed_frog' -and $col -eq 3) { $dy -= [Math]::Min(12,$dy-2) }
            for ($y=0; $y -lt $h; $y++) {
                $sy = $rect.Y + [int][Math]::Floor(($y+0.5)*$rect.Height/$h)
                for ($x=0; $x -lt $w; $x++) {
                    $sx = $rect.X + [int][Math]::Floor(($x+0.5)*$rect.Width/$w)
                    $pixel=$source.GetPixel($sx,$sy)
                    if ($pixel.A -lt 128) { continue }
                    $solid = [Drawing.Color]::FromArgb(255,$pixel)
                    $atlas.SetPixel($ax+$dx+$x,$ay+$dy+$y,$solid)
                    $strip.SetPixel($col*176+88-[int]($cw/2)+$dx+$x,$i*136+130-$ch+$dy+$y,$solid)
                }
            }
            [ordered]@{id=$poses[$col];rect=[ordered]@{x=$ax;y=$ay;width=$cw;height=$ch}
                anchor=[ordered]@{x=[int][Math]::Floor($cw/2);y=$ch};sourcePoseColumn=$col}
        }
        $catalog.monsters += [ordered]@{id="wild_$id";name=$name;attackPose=$attack;frames=$frames
            clips=$catalog.monsters[0].clips}
        Write-Output "$name $cw x $ch"
    }
    $idleSheet.Dispose()
    $attackSheet.Dispose()
}
$atlas.Save("$PSScriptRoot/monsters-atlas.png",[Drawing.Imaging.ImageFormat]::Png)
$strip.Save("$PSScriptRoot/poses.png",[Drawing.Imaging.ImageFormat]::Png)
$strip.Dispose()
$atlas.Dispose()
$catalog | ConvertTo-Json -Depth 12 | Set-Content "$PSScriptRoot/monsters-animations.json" -Encoding utf8
$template = Get-Content "$PSScriptRoot/preview.template.html" -Encoding utf8 -Raw
$template.Replace('__MONSTER_DATA__',($catalog | ConvertTo-Json -Depth 12 -Compress)) | Set-Content "$PSScriptRoot/preview.html" -Encoding utf8 -NoNewline
