using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace FullWidget.Core;

/// What a wallpaper looks like where the widgets would go (stage 5, one sentence to a whole desk):
/// for each ninth of the work area how much detail it has and how light it is, where faces are
/// (no widget goes on a face), and its main colours (an accent to suggest). Worked out on this PC
/// from the picture as Windows shows it on the screen (filled, fitted, centred…); the picture itself
/// goes to the AI only when the user lets a model that can see have it (Picture).
sealed class WallLook
{
    /// The ninths, row by row: top-left, top, top-right, left, center, right, bottom-left…
    public double[] Detail { get; init; } = new double[9];
    public double[] Light { get; init; } = new double[9];
    /// Faces, in DIP from the work area's top-left corner.
    public List<DeskLayout.RectD> Faces { get; init; } = new();
    /// Windows could look for faces (false: an edition without the face detector, or it failed).
    public bool FacesChecked { get; init; }
    /// Main colours, most of the picture first: "#rrggbb".
    public List<string> Colors { get; init; } = new();
    /// A colour from the picture that would do as an accent, or null when it is all greys.
    public string? Accent { get; init; }
    /// The work area as shown, 640 pixels across, PNG.
    public byte[]? Picture { get; init; }

    /// "calm", "some" or "busy".
    public string DetailWord(int ninth) => Detail[ninth] < 0.16 ? "calm" : Detail[ninth] > 0.42 ? "busy" : "some";
    public string LightWord(int ninth) => Light[ninth] < 0.36 ? "dark" : Light[ninth] > 0.68 ? "light" : "mid";
}

static class WallLooks
{
    static readonly Dictionary<string, WallLook> Cache = new();

    /// The ninth (0–8) a point of a w × h work area is in.
    public static int NinthOf(double x, double y, double w, double h) =>
        (int)Math.Clamp(Math.Floor(y / (h / 3)), 0, 2) * 3 + (int)Math.Clamp(Math.Floor(x / (w / 3)), 0, 2);

    /// Looks at a wallpaper as it shows on a screen: bounds and workArea in physical pixels, scale
    /// as Windows' (1.5 for 150%). Null when the picture can't be read.
    public static async Task<WallLook?> AnalyzeAsync(string file, string fit, Rectangle bounds, Rectangle workArea, double scale)
    {
        string key;
        try
        {
            var fi = new FileInfo(file);
            if (!fi.Exists || fi.Length > 200L << 20) return null;
            key = $"{fi.FullName}|{fi.Length}|{fi.LastWriteTimeUtc.Ticks}|{fit}|{bounds}|{workArea}|{scale}";
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException) { return null; }
        lock (Cache) if (Cache.TryGetValue(key, out var known)) return known;

        var look = await Task.Run(async () =>
        {
            Image? image;
            try { image = Image.FromFile(file); }
            catch (Exception ex) when (ex is OutOfMemoryException or IOException or ArgumentException or ExternalException)
            {
                Log.Warn($"Wallpaper look: can't read {Path.GetFileName(file)} ({ex.Message})");
                return null;
            }
            using (image)
            {
                var started = DateTime.UtcNow;
                var (detail, light, colors, accent) = Measure(image, fit, bounds, workArea);
                byte[]? picture = null;
                try { picture = Draw(image, fit, bounds, workArea, 640); }
                catch (Exception ex) when (ex is ArgumentException or ExternalException or OutOfMemoryException) { Log.Warn($"Wallpaper look: no picture ({ex.Message})"); }
                var faces = await FacesAsync(image, fit, bounds, workArea, scale);
                Log.Info($"Wallpaper look: {Path.GetFileName(file)} ({image.Width}×{image.Height}, {fit}) in {(DateTime.UtcNow - started).TotalMilliseconds:0} ms: " +
                         $"detail {string.Join(" ", detail.Select(d => d.ToString("0.00")))}, {(faces == null ? "faces not checked" : $"{faces.Count} face(s)")}, accent {accent ?? "none"}");
                return new WallLook { Detail = detail, Light = light, Colors = colors, Accent = accent, Picture = picture, Faces = faces ?? new(), FacesChecked = faces != null };
            }
        });
        if (look != null)
            lock (Cache)
            {
                if (Cache.Count > 8) Cache.Clear();
                Cache[key] = look;
            }
        return look;
    }

    /// Only the picture of the work area as the screen shows it, `width` pixels across, as a PNG:
    /// for the workshop by hand to arrange a desk on (App.Handshop.cs). Null when it can't be read.
    public static async Task<byte[]?> PictureAsync(string file, string fit, Rectangle bounds, Rectangle workArea, int width)
    {
        string key;
        try
        {
            var fi = new FileInfo(file);
            if (!fi.Exists || fi.Length > 200L << 20) return null;
            key = $"pic|{fi.FullName}|{fi.Length}|{fi.LastWriteTimeUtc.Ticks}|{fit}|{bounds}|{workArea}|{width}";
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException) { return null; }
        lock (Pictures) if (Pictures.TryGetValue(key, out var known)) return known;
        var png = await Task.Run(() =>
        {
            try
            {
                using var image = Image.FromFile(file);
                return Draw(image, fit, bounds, workArea, width);
            }
            catch (Exception ex) when (ex is OutOfMemoryException or IOException or ArgumentException or ExternalException)
            {
                Log.Warn($"Wallpaper picture: can't draw {Path.GetFileName(file)} ({ex.Message})");
                return null;
            }
        });
        if (png != null)
            lock (Pictures)
            {
                if (Pictures.Count > 4) Pictures.Clear();
                Pictures[key] = png;
            }
        return png;
    }

    static readonly Dictionary<string, byte[]> Pictures = new();

    /// Where a picture of iw × ih goes on a screen of bw × bh for each way Windows shows it.
    static RectangleF Placed(int iw, int ih, int bw, int bh, string fit)
    {
        switch (fit)
        {
            case "fit":
            {
                float k = Math.Min((float)bw / iw, (float)bh / ih);
                return new RectangleF((bw - iw * k) / 2, (bh - ih * k) / 2, iw * k, ih * k);
            }
            case "stretch": return new RectangleF(0, 0, bw, bh);
            case "center": return new RectangleF((bw - iw) / 2f, (bh - ih) / 2f, iw, ih);
            case "tile": return new RectangleF(0, 0, iw, ih);
            default: // fill, and span (a picture across all screens: as good as filling this one)
            {
                float k = Math.Max((float)bw / iw, (float)bh / ih);
                return new RectangleF((bw - iw * k) / 2, (bh - ih * k) / 2, iw * k, ih * k);
            }
        }
    }

    /// Each place the picture is drawn at on the screen (more than one when tiled).
    static IEnumerable<RectangleF> Copies(Image image, string fit, Rectangle bounds)
    {
        var r = Placed(image.Width, image.Height, bounds.Width, bounds.Height, fit);
        if (fit != "tile") { yield return r; yield break; }
        int n = 0;
        for (float y = 0; y < bounds.Height && n < 400; y += r.Height)
            for (float x = 0; x < bounds.Width && n < 400; x += r.Width, n++)
                yield return r with { X = x, Y = y };
    }

    /// The work area as the screen shows it, `width` pixels across.
    static Bitmap Render(Image image, string fit, Rectangle bounds, Rectangle workArea, int width)
    {
        int height = Math.Max(1, (int)Math.Round(width * (double)workArea.Height / workArea.Width));
        var bmp = new Bitmap(width, height, PixelFormat.Format24bppRgb);
        using var g = Graphics.FromImage(bmp);
        g.Clear(Color.Black);
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        float k = (float)width / workArea.Width;
        g.ScaleTransform(k, k);
        g.TranslateTransform(bounds.X - workArea.X, bounds.Y - workArea.Y);
        using var attrs = new ImageAttributes();
        attrs.SetWrapMode(WrapMode.TileFlipXY); // no dark seam at the edges
        foreach (var r in Copies(image, fit, bounds))
            g.DrawImage(image, Rectangle.Round(r), 0, 0, image.Width, image.Height, GraphicsUnit.Pixel, attrs);
        return bmp;
    }

    static byte[] Draw(Image image, string fit, Rectangle bounds, Rectangle workArea, int width)
    {
        using var bmp = Render(image, fit, bounds, workArea, width);
        using var ms = new MemoryStream();
        bmp.Save(ms, ImageFormat.Png);
        return ms.ToArray();
    }

    /// The picture of the work area as a model that sees is sent it: a faint grid every 10% of its
    /// width and height, numbered along the top and the left edge, and the boxes given (x, y, width,
    /// height in percent; numbered from 1: the widgets where they are now). The picture as it was
    /// when it can't be read.
    public static byte[] Sketch(byte[] png, IReadOnlyList<double[]>? boxes = null)
    {
        try
        {
            using var src = Image.FromStream(new MemoryStream(png));
            using var bmp = new Bitmap(src.Width, src.Height, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(bmp))
            {
                g.DrawImage(src, 0, 0, src.Width, src.Height);
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                float w = bmp.Width, h = bmp.Height;
                using var shade = new Pen(Color.FromArgb(80, 0, 0, 0), 1);
                using var line = new Pen(Color.FromArgb(110, 255, 255, 255), 1);
                using var small = new Font("Segoe UI", 10f, FontStyle.Bold, GraphicsUnit.Pixel);
                void Words(string text, Font font, float x, float y)
                {
                    g.DrawString(text, font, Brushes.Black, x + 1, y + 1);
                    g.DrawString(text, font, Brushes.White, x, y);
                }
                for (int k = 1; k < 10; k++)
                {
                    float x = (float)Math.Round(w * k / 10), y = (float)Math.Round(h * k / 10);
                    g.DrawLine(shade, x + 1, 0, x + 1, h);
                    g.DrawLine(line, x, 0, x, h);
                    g.DrawLine(shade, 0, y + 1, w, y + 1);
                    g.DrawLine(line, 0, y, w, y);
                    Words((k * 10).ToString(), small, x + 2, 1);
                    Words((k * 10).ToString(), small, 2, y + 1);
                }
                if (boxes != null)
                {
                    using var fill = new SolidBrush(Color.FromArgb(150, 14, 17, 22));
                    using var edge = new Pen(Color.FromArgb(235, 255, 255, 255), 2);
                    using var big = new Font("Segoe UI", 15f, FontStyle.Bold, GraphicsUnit.Pixel);
                    using var middle = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
                    for (int i = 0; i < boxes.Count; i++)
                    {
                        var b = boxes[i];
                        var r = new RectangleF((float)(b[0] / 100 * w), (float)(b[1] / 100 * h), (float)(b[2] / 100 * w), (float)(b[3] / 100 * h));
                        g.FillRectangle(fill, r);
                        g.DrawRectangle(edge, r.X, r.Y, r.Width, r.Height);
                        g.DrawString((i + 1).ToString(), big, Brushes.White, r, middle);
                    }
                }
            }
            using var ms = new MemoryStream();
            bmp.Save(ms, ImageFormat.Png);
            return ms.ToArray();
        }
        catch (Exception ex) when (ex is ArgumentException or ExternalException or OutOfMemoryException)
        {
            return png;
        }
    }

    /// Detail (how much the brightness changes from pixel to pixel) and lightness per ninth, and
    /// the main colours, from a small copy of the work area.
    static (double[] detail, double[] light, List<string> colors, string? accent) Measure(Image image, string fit, Rectangle bounds, Rectangle workArea)
    {
        using var bmp = Render(image, fit, bounds, workArea, 240);
        int w = bmp.Width, h = bmp.Height;
        var rgb = new byte[w * h * 3];
        var data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
        try
        {
            for (int y = 0; y < h; y++) Marshal.Copy(data.Scan0 + y * data.Stride, rgb, y * w * 3, w * 3);
        }
        finally { bmp.UnlockBits(data); }

        var lum = new double[w * h];
        for (int i = 0; i < w * h; i++) lum[i] = 0.114 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.299 * rgb[i * 3 + 2]; // BGR
        double[] edge = new double[9], bright = new double[9];
        int[] count = new int[9], all = new int[9];
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                int n = NinthOf(x + 0.5, y + 0.5, w, h);
                bright[n] += lum[y * w + x];
                all[n]++;
                if (x == 0 || y == 0 || x == w - 1 || y == h - 1) continue;
                edge[n] += Math.Abs(lum[y * w + x + 1] - lum[y * w + x - 1]) + Math.Abs(lum[(y + 1) * w + x] - lum[(y - 1) * w + x]);
                count[n]++;
            }
        var detail = new double[9];
        var light = new double[9];
        for (int n = 0; n < 9; n++)
        {
            detail[n] = Math.Round(Math.Clamp(count[n] > 0 ? edge[n] / count[n] / 36.0 : 0, 0, 1), 3);
            light[n] = Math.Round(all[n] > 0 ? bright[n] / all[n] / 255.0 : 0, 3);
        }
        var (colors, accent) = Palette(rgb, w * h);
        return (detail, light, colors, accent);
    }

    /// The main colours (4 bits a channel, near ones merged) and the one that would make an accent:
    /// colourful enough, not too dark or light, and covering some of the picture.
    static (List<string> colors, string? accent) Palette(byte[] bgr, int pixels)
    {
        var buckets = new Dictionary<int, (long b, long g, long r, int n)>();
        for (int i = 0; i < pixels; i++)
        {
            int b = bgr[i * 3], g = bgr[i * 3 + 1], r = bgr[i * 3 + 2];
            int key = (r >> 4) << 8 | (g >> 4) << 4 | b >> 4;
            buckets.TryGetValue(key, out var s);
            buckets[key] = (s.b + b, s.g + g, s.r + r, s.n + 1);
        }
        var merged = new List<(double r, double g, double b, int n)>();
        foreach (var (sb, sg, sr, n) in buckets.Values.OrderByDescending(v => v.n))
        {
            double r = (double)sr / n, g = (double)sg / n, b = (double)sb / n;
            int j = merged.FindIndex(m => Math.Abs(m.r - r) + Math.Abs(m.g - g) + Math.Abs(m.b - b) < 60);
            if (j < 0) merged.Add((r, g, b, n));
            else
            {
                var m = merged[j];
                int t = m.n + n;
                merged[j] = ((m.r * m.n + r * n) / t, (m.g * m.n + g * n) / t, (m.b * m.n + b * n) / t, t);
            }
        }
        merged.Sort((a, b) => b.n.CompareTo(a.n));
        var colors = merged.Where(m => m.n >= pixels * 0.03).Take(5).Select(m => Hex(m.r, m.g, m.b)).ToList();

        string? accent = null;
        double best = 0;
        foreach (var m in merged.Take(24))
        {
            var (hue, sat, lig) = Hsl(m.r, m.g, m.b);
            double share = (double)m.n / pixels;
            if (sat < 0.28 || lig < 0.12 || lig > 0.9 || share < 0.004) continue;
            double score = sat * Math.Sqrt(share);
            if (score <= best) continue;
            best = score;
            // bright enough to read on a dark card, still the picture's colour
            accent = FromHsl(hue, Math.Max(sat, 0.5), Math.Clamp(lig, 0.55, 0.7));
        }
        return (colors, accent);
    }

    static string Hex(double r, double g, double b) => $"#{(int)Math.Round(r):x2}{(int)Math.Round(g):x2}{(int)Math.Round(b):x2}";

    public static (double h, double s, double l) Hsl(double r, double g, double b)
    {
        r /= 255; g /= 255; b /= 255;
        double max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b)), l = (max + min) / 2, d = max - min;
        if (d < 1e-9) return (0, 0, l);
        double s = d / (1 - Math.Abs(2 * l - 1));
        double h = max == r ? (g - b) / d % 6 : max == g ? (b - r) / d + 2 : (r - g) / d + 4;
        return ((h * 60 + 360) % 360, Math.Min(1, s), l);
    }

    static string FromHsl(double h, double s, double l)
    {
        double c = (1 - Math.Abs(2 * l - 1)) * s, x = c * (1 - Math.Abs(h / 60 % 2 - 1)), m = l - c / 2;
        var (r, g, b) = h < 60 ? (c, x, 0.0) : h < 120 ? (x, c, 0.0) : h < 180 ? (0.0, c, x) : h < 240 ? (0.0, x, c) : h < 300 ? (x, 0.0, c) : (c, 0.0, x);
        return Hex((r + m) * 255, (g + m) * 255, (b + m) * 255);
    }

    /// The faces in the picture, found by Windows (Providers/Faces.cs) on a grey copy at most 1600
    /// pixels long, and put where they show on the work area, in DIP; null when Windows can't look.
    static async Task<List<DeskLayout.RectD>?> FacesAsync(Image image, string fit, Rectangle bounds, Rectangle workArea, double scale)
    {
        double f = Math.Min(1, 1600.0 / Math.Max(image.Width, image.Height));
        int w = Math.Max(16, (int)Math.Round(image.Width * f)), h = Math.Max(16, (int)Math.Round(image.Height * f));
        byte[] gray;
        try
        {
            using var bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(bmp))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.DrawImage(image, 0, 0, w, h);
            }
            gray = new byte[w * h];
            var row = new byte[w * 3];
            var data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                for (int y = 0; y < h; y++)
                {
                    Marshal.Copy(data.Scan0 + y * data.Stride, row, 0, w * 3);
                    for (int x = 0; x < w; x++) gray[y * w + x] = (byte)Math.Round(0.114 * row[x * 3] + 0.587 * row[x * 3 + 1] + 0.299 * row[x * 3 + 2]);
                }
            }
            finally { bmp.UnlockBits(data); }
        }
        catch (Exception ex) when (ex is ArgumentException or ExternalException or OutOfMemoryException) { Log.Warn($"Wallpaper look: no grey copy for faces ({ex.Message})"); return null; }

        var boxes = await Providers.Faces.FindAsync(gray, w, h);
        if (boxes == null) return null;
        var faces = new List<DeskLayout.RectD>();
        double waW = workArea.Width / scale, waH = workArea.Height / scale;
        foreach (var copy in Copies(image, fit, bounds))
        {
            double kx = copy.Width / image.Width / f, ky = copy.Height / image.Height / f;
            foreach (var b in boxes)
            {
                // picture → screen → work area, in DIP; only the part on the work area counts
                double x = (copy.X + b.X * kx + bounds.X - workArea.X) / scale, y = (copy.Y + b.Y * ky + bounds.Y - workArea.Y) / scale;
                double x2 = x + b.Width * kx / scale, y2 = y + b.Height * ky / scale;
                x = Math.Max(0, x); y = Math.Max(0, y); x2 = Math.Min(waW, x2); y2 = Math.Min(waH, y2);
                if (x2 - x < 4 || y2 - y < 4) continue;
                faces.Add(new DeskLayout.RectD(Math.Round(x, 1), Math.Round(y, 1), Math.Round(x2 - x, 1), Math.Round(y2 - y, 1)));
                if (faces.Count >= 64) return faces;
            }
        }
        return faces;
    }
}
