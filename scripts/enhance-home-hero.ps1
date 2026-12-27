# Run with Windows PowerShell 5.1 for System.Drawing support.
if ($PSVersionTable.PSEdition -eq 'Core') {
    & "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -File $PSCommandPath
    exit $LASTEXITCODE
}
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class HomeHeroEnhancer {
    public static void Enhance(string source, string destination) {
        using (var original = new Bitmap(source))
        using (var output = new Bitmap(original.Width * 4, original.Height * 4, PixelFormat.Format24bppRgb)) {
            using (var graphics = Graphics.FromImage(output)) {
                graphics.CompositingQuality = CompositingQuality.HighQuality;
                graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
                using (var attributes = new ImageAttributes()) {
                    attributes.SetWrapMode(WrapMode.TileFlipXY);
                    graphics.DrawImage(original, new Rectangle(0, 0, output.Width, output.Height),
                        0, 0, original.Width, original.Height, GraphicsUnit.Pixel, attributes);
                }
            }
            var rect = new Rectangle(0, 0, output.Width, output.Height);
            var data = output.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
            try {
                int stride = data.Stride;
                byte[] pixels = new byte[stride * output.Height];
                Marshal.Copy(data.Scan0, pixels, 0, pixels.Length);
                byte[] sharpened = (byte[])pixels.Clone();
                const int radius = 2;
                for (int y = radius; y < output.Height - radius; y++) {
                    for (int x = radius; x < output.Width - radius; x++) {
                        for (int c = 0; c < 3; c++) {
                            int i = y * stride + x * 3 + c;
                            double blur = (pixels[i - 6] + pixels[i + 6] +
                                pixels[i - 2 * stride] + pixels[i + 2 * stride] + 4 * pixels[i]) / 8.0;
                            int value = (int)Math.Round(pixels[i] + 0.5 * (pixels[i] - blur));
                            sharpened[i] = (byte)Math.Max(0, Math.Min(255, value));
                        }
                    }
                }
                Marshal.Copy(sharpened, 0, data.Scan0, sharpened.Length);
            } finally { output.UnlockBits(data); }
            output.Save(destination, ImageFormat.Png);
        }
    }
}
'@

$root = Split-Path -Parent $PSScriptRoot
[HomeHeroEnhancer]::Enhance((Join-Path $root 'img/hero.png'), (Join-Path $root 'img/hero-hd.png'))
