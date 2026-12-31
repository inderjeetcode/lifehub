Add-Type -AssemblyName System.Drawing
$root = Join-Path $PSScriptRoot '../android/app/src/main/res'

function New-LifeHubMark($graphics, [float]$x, [float]$y, [float]$size) {
    $bounds = [System.Drawing.RectangleF]::new($x, $y, $size, $size)
    $brush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        $bounds, [System.Drawing.ColorTranslator]::FromHtml('#0ea5e9'),
        [System.Drawing.ColorTranslator]::FromHtml('#10b981'), 45.0
    )
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $radius = $size * 0.42
    $path.AddArc($x, $y, $radius, $radius, 180, 90)
    $path.AddArc($x + $size - $radius, $y, $radius, $radius, 270, 90)
    $path.AddArc($x + $size - $radius, $y + $size - $radius, $radius, $radius, 0, 90)
    $path.AddArc($x, $y + $size - $radius, $radius, $radius, 90, 90)
    $path.CloseFigure()
    $graphics.FillPath($brush, $path)
    $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::White, ($size * 0.105))
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $graphics.DrawLines($pen, [System.Drawing.PointF[]]@(
        [System.Drawing.PointF]::new(($x + $size * 0.38), ($y + $size * 0.28)),
        [System.Drawing.PointF]::new(($x + $size * 0.38), ($y + $size * 0.71)),
        [System.Drawing.PointF]::new(($x + $size * 0.66), ($y + $size * 0.71))
    ))
    $pen.Dispose()
    $path.Dispose()
    $brush.Dispose()
}

$images = Get-ChildItem -LiteralPath $root -Recurse -File | Where-Object {
    $_.Name -in @('ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png', 'splash.png')
}
foreach ($file in $images) {
    $original = [System.Drawing.Image]::FromFile($file.FullName)
    $width = $original.Width
    $height = $original.Height
    $original.Dispose()
    $bitmap = [System.Drawing.Bitmap]::new($width, $height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    if ($file.Name -eq 'splash.png') {
        $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml('#eef4fa'))
        $size = [Math]::Min($width, $height) * 0.26
    } else {
        $graphics.Clear([System.Drawing.Color]::Transparent)
        $size = $width * $(if ($file.Name -eq 'ic_launcher_foreground.png') { 0.60 } else { 0.94 })
    }
    New-LifeHubMark $graphics (($width - $size) / 2) (($height - $size) / 2) $size
    $graphics.Dispose()
    $bitmap.Save($file.FullName, [System.Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
}
