Add-Type -AssemblyName System.Drawing
$source = Join-Path $PSScriptRoot '../../art/region01_design/companions/companions-portrait-source.png'
$destination = Join-Path $PSScriptRoot '../assets/resources/gameplay/interaction'
$image = [System.Drawing.Bitmap]::FromFile((Resolve-Path $source))
try {
    foreach ($row in @(
        @{ Name='speaker-wen-lan'; X=72; Y=15; Width=530; Height=620 },
        @{ Name='speaker-qiao-lin'; X=850; Y=5; Width=530; Height=620 }
    )) {
        $output = New-Object System.Drawing.Bitmap 128,128
        $canvas = [System.Drawing.Graphics]::FromImage($output)
        $canvas.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
        $canvas.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
        $canvas.Clear([System.Drawing.Color]::Transparent)
        $canvas.DrawImage($image, [System.Drawing.Rectangle]::new(0,0,128,128), [System.Drawing.Rectangle]::new($row.X,$row.Y,$row.Width,$row.Height), [System.Drawing.GraphicsUnit]::Pixel)
        $canvas.Dispose()
        $output.Save((Join-Path $destination ($row.Name+'.png')), [System.Drawing.Imaging.ImageFormat]::Png)
        $output.Dispose()
    }
} finally { $image.Dispose() }
$keeperSource = Join-Path $PSScriptRoot '../../art/region01_design/companions/keeper-source.png'
$keeper = [System.Drawing.Bitmap]::FromFile((Resolve-Path $keeperSource))
try {
    $output = New-Object System.Drawing.Bitmap 192,128
    $canvas = [System.Drawing.Graphics]::FromImage($output)
    $canvas.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
    $canvas.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
    $canvas.Clear([System.Drawing.Color]::Transparent)
    $canvas.DrawImage($keeper, [System.Drawing.Rectangle]::new(0,0,192,128), [System.Drawing.Rectangle]::new(0,80,1536,850), [System.Drawing.GraphicsUnit]::Pixel)
    $canvas.Dispose()
    $output.Save((Join-Path $PSScriptRoot '../assets/resources/gameplay/v1/keeper.png'), [System.Drawing.Imaging.ImageFormat]::Png)
    $output.Dispose()
} finally { $keeper.Dispose() }
$mapSource = Join-Path $PSScriptRoot '../../art/region01_design/companions/companions-map-source.png'
$map = [System.Drawing.Bitmap]::FromFile((Resolve-Path $mapSource))
try {
    $output = New-Object System.Drawing.Bitmap 128,64
    $canvas = [System.Drawing.Graphics]::FromImage($output)
    $canvas.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
    $canvas.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
    $canvas.Clear([System.Drawing.Color]::Transparent)
    for ($row=0; $row -lt 2; $row++) {
        for ($column=0; $column -lt 4; $column++) {
            $sourceCell = [System.Drawing.Rectangle]::new(
                [int]($column * $map.Width / 4), [int]($row * $map.Height / 2),
                [int]($map.Width / 4), [int]($map.Height / 2))
            $canvas.DrawImage($map,[System.Drawing.Rectangle]::new($column*32,$row*32,32,32),$sourceCell,[System.Drawing.GraphicsUnit]::Pixel)
        }
    }
    $canvas.Dispose()
    $output.Save((Join-Path $PSScriptRoot '../assets/resources/gameplay/v1/companions.png'), [System.Drawing.Imaging.ImageFormat]::Png)
    $output.Dispose()
} finally { $map.Dispose() }
