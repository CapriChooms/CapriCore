// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace Capri.Setup.Cyberpunk {
    // All posters ship with the documentation. Network access only happens
    // when the user explicitly follows a fixed HTTPS link in their browser.
    internal class MediaLink : System.Windows.Forms.Button {
        private string destination;
        internal MediaLink(string caption, string address) {
            DoubleBuffered = ResizeRedraw = true;
            FlatStyle = FlatStyle.Flat;
            FlatAppearance.BorderSize = 0;
            AccessibleRole = AccessibleRole.Link;
            Cursor = Cursors.Hand;
            SetDestination(caption, address);
        }
        internal void SetDestination(string caption, string address) {
            AccessibleName = Text = caption;
            AccessibleDescription = destination = address;
        }
        protected override void OnClick(EventArgs e) {
            string url = destination;
            base.OnClick(e);
            try { using (Process.Start(new ProcessStartInfo(url) { UseShellExecute = true })) { } }
            catch (System.ComponentModel.Win32Exception) { MessageBox.Show(FindForm(), url, Text); }
        }
        private bool hovered;
        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hovered = true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hovered = false; Invalidate(); }
        protected override void OnVisibleChanged(EventArgs e) {
            if (!Visible) hovered = false;
            base.OnVisibleChanged(e);
        }
        protected bool Active {
            get { return (Focused && ShowFocusCues) || hovered; }
        }
    }

    // One large poster with a real, keyboard-accessible play button and two
    // independent navigation buttons. No video player, codec or web view.
    public sealed class SetupGallery : System.Windows.Forms.Panel {
        private readonly Poster play;
        private readonly System.Windows.Forms.Button previous, next;
        private readonly System.Windows.Forms.Timer rotation = new System.Windows.Forms.Timer { Interval = 8000 };
        public int SelectedIndex { get { return play.Index; } }
        public void SetRussianInterface(bool enabled) {
            play.SetRussianInterface(enabled);
        }

        public SetupGallery(string root, string language) {
            bool ru = language == "ru";
            AccessibleName = ru ? "Трейлеры" : "Trailers";
            AccessibleRole = AccessibleRole.Grouping;
            DoubleBuffered = true;
            play = new Poster(Path.Combine(root, "docs", "readme"), ru);
            previous = Arrow("previous", ru ? "Предыдущий трейлер" : "Previous trailer", "‹", -1);
            next = Arrow("next", ru ? "Следующий трейлер" : "Next trailer", "›", 1);
            play.Controls.AddRange(new Control[] { previous, next });
            Controls.Add(play);
            rotation.Tick += delegate {
                Form form = FindForm();
                if (form == null || form.WindowState == FormWindowState.Minimized ||
                    ContainsFocus || ClientRectangle.Contains(PointToClient(Cursor.Position))) return;
                if (!ProgressBar.MotionAllowed()) { rotation.Stop(); return; }
                MoveSlide(1);
            };
        }
        private System.Windows.Forms.Button Arrow(string name, string label, string symbol, int step) {
            var button = new StepButton {
                Name = name, AccessibleName = label, Cursor = Cursors.Hand, TabIndex = step < 0 ? 1 : 2,
                FlatStyle = FlatStyle.Flat, Text = symbol, UseMnemonic = false
            };
            button.Click += delegate { MoveSlide(step); };
            return button;
        }
        private sealed class StepButton : System.Windows.Forms.Button {
            internal StepButton() { DoubleBuffered = ResizeRedraw = true; }
            protected override void OnPaint(PaintEventArgs e) {
                if (SystemInformation.HighContrast) { base.OnPaint(e); return; }
                bool active = (Focused && ShowFocusCues) || ClientRectangle.Contains(PointToClient(Cursor.Position));
                var g = e.Graphics;
                var poster = Parent as Poster;
                if (poster == null || Width < 4 || Height < 4) return;
                var state = g.Save();
                g.TranslateTransform(-Left,-Top);
                poster.PaintSlide(g);
                g.Restore(state);
                if (active) LiquidGlass.Shine(g,ClientRectangle,Width*.5f,Ink.Cyan,true);
                float d = Width * (TabIndex == 1 ? -.09f : .09f);
                float x = Width / 2f, y = Height / 2f;

                g.SmoothingMode = SmoothingMode.AntiAlias;
                using (var line = new Pen(active ? Ink.Cyan : Color.White, Math.Max(1f, Width/18f)))
                    g.DrawLines(line,new[] { new PointF(x-d,y-2*d),new PointF(x+d,y),new PointF(x-d,y+2*d) });
            }
        }
        protected override void OnLayout(LayoutEventArgs e) {
            base.OnLayout(e);
            if (Controls.Count != 1) return;
            play.Bounds = ClientRectangle;
            int side = play.ArrowSize;
            int pad = Math.Max(2, side / 3);
            int y = Height - side - pad;
            previous.SetBounds(Width - 2*side - pad - pad/2, y, side, side);
            next.SetBounds(Width - side - pad, y, side, side);
        }
        private void MoveSlide(int step) {
            play.SelectSlide(step);
            if (rotation.Enabled) { rotation.Stop(); rotation.Start(); }
        }
        protected override bool ProcessCmdKey(ref Message msg, Keys keyData) {
            if (keyData != Keys.Left && keyData != Keys.Right) return base.ProcessCmdKey(ref msg, keyData);
            MoveSlide(keyData == Keys.Left ? -1 : 1);
            return true;
        }
        protected override void OnVisibleChanged(EventArgs e) {
            base.OnVisibleChanged(e);
            rotation.Enabled = Visible && IsHandleCreated && ProgressBar.MotionAllowed();
            if (!Visible) play.StopFade();
        }
        protected override void OnHandleCreated(EventArgs e) {
            base.OnHandleCreated(e);
            rotation.Enabled = Visible && ProgressBar.MotionAllowed();
        }
        protected override void OnHandleDestroyed(EventArgs e) { rotation.Stop(); base.OnHandleDestroyed(e); }
        protected override void Dispose(bool disposing) {
            if (disposing) rotation.Dispose();
            base.Dispose(disposing);
        }

        private sealed class Poster : MediaLink {
            private sealed class Trailer {
                internal readonly string Title, Version, File, Url, RussianUrl;
                internal readonly Color Accent;
                internal readonly bool AlignTop;
                internal Trailer(string title, string version, string file, string videoId, Color accent, bool alignTop = false, string russianUrl = null) {
                    Title = title;
                    Version = version;
                    File = file;
                    Url = "https://www.youtube.com/watch?v=" + videoId;
                    RussianUrl = russianUrl ?? Url;
                    Accent = accent;
                    AlignTop = alignTop;
                }
            }
            private static readonly Trailer[] Trailers = {
                new Trailer("Afterglow", "1.5.0", "trailer-afterglow.jpg", "XhzAQodCP8o", Color.FromArgb(255, 190, 91)),
                new Trailer("Johnny Silverhand", "1.4", "trailer-johnny.jpg", "IqrKC5lBw5c", Ink.Cyan, true),
                new Trailer("Capri", "1.0", "trailer-capri.jpg", "IkLp7tqWEq4", Color.FromArgb(255, 108, 128),
                    russianUrl: "https://capri-core.com/#media/watch-trailer")
            };
            private readonly string folder, watch;
            private bool russianInterface;
            private readonly Bitmap[] slides = new Bitmap[Trailers.Length];
            private readonly System.Windows.Forms.Timer fade = new System.Windows.Forms.Timer { Interval = 20 };
            private readonly Stopwatch clock = new Stopwatch();
            private int old;
            public int Index { get; private set; }
            internal int ArrowSize { get { return Math.Min(Height / 5, Font.Height * 2); } }

            internal Poster(string path, bool ru) : base("", Trailers[0].Url) {
                folder = path;
                Name = "play";
                TabIndex = 0;
                watch = ru ? "Трейлер" : "Trailer";
                russianInterface = ru;
                SelectSlide(0);
                fade.Tick += delegate {
                    if (clock.ElapsedMilliseconds >= 350 || !Visible) StopFade();
                    Invalidate(true);
                };
            }
            internal void SetRussianInterface(bool enabled) {
                if (russianInterface == enabled) return;
                russianInterface = enabled;
                UpdateDestination();
            }
            private void UpdateDestination() {
                var trailer = Trailers[Index];
                SetDestination(watch + " · " + trailer.Title + " " + trailer.Version,
                    russianInterface ? trailer.RussianUrl : trailer.Url);
            }
            internal void SelectSlide(int step) {
                old = Index;
                Index = (Index + step + Trailers.Length) % Trailers.Length;
                UpdateDestination();
                if (Visible && old != Index && ProgressBar.MotionAllowed()) { clock.Restart(); fade.Start(); }
                else StopFade();
                Invalidate(true);
            }
            internal void StopFade() { fade.Stop(); clock.Reset(); }
            protected override void Dispose(bool disposing) {
                if (disposing) {
                    fade.Dispose();
                    foreach (var slide in slides) if (slide != null) slide.Dispose();
                }
                base.Dispose(disposing);
            }
            // Precompose the crop and type once for each visible poster size.
            private Bitmap Slide(int index) {
                var trailer = Trailers[index];
                var image = slides[index];
                if (image != null && image.Size == Size) return image;
                if (image != null) image.Dispose();
                image = slides[index] = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb);
                using (var g = Graphics.FromImage(image)) {
                    g.Clear(Ink.Canvas);
                    g.InterpolationMode = InterpolationMode.HighQualityBilinear;
                    try {
                        using (var source = Image.FromFile(Path.Combine(folder, trailer.File))) {
                            float scale = Math.Max(Width / (float)source.Width, Height / (float)source.Height);
                            float w = Width / scale, h = Height / scale;
                            g.DrawImage(source, ClientRectangle, (source.Width-w)/2, trailer.AlignTop ? 0 : (source.Height-h)/2, w, h, GraphicsUnit.Pixel);
                        }
                    } catch (ArgumentException) { } catch (IOException) { }
                    AfterglowArt.Gradient(g, ClientRectangle, 90, new[] {
                        Color.FromArgb(115, 3, 8, 15), Color.FromArgb(0, 3, 8, 15),
                        Color.FromArgb(32, 3, 8, 15), Color.FromArgb(246, 3, 8, 15)
                    }, new[] { 0f, .22f, .46f, 1f });
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    int side = ArrowSize, pad = Math.Max(2, side/3);
                    int cy = Height - pad - side/2;
                    var accent = trailer.Accent;
                    int chip = Math.Max(12, Font.Height*3/2);
                    var flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine |
                        TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis;
                    using (var small = new Font(Font.FontFamily, Font.Size*.91f, FontStyle.Bold, GraphicsUnit.Pixel))
                    using (var title = new Font(Font.FontFamily, Math.Min(Font.Size*1.52f, Width/20f), FontStyle.Bold, GraphicsUnit.Pixel)) {
                        string badge = watch.ToUpperInvariant() + "   /   " + trailer.Version;
                        int bw = TextRenderer.MeasureText(g, badge, small, new Size(int.MaxValue, int.MaxValue), flags & ~TextFormatFlags.EndEllipsis).Width + pad*2;
                        var tag = new Rectangle(pad,pad,Math.Min(Width-2*pad,bw),chip);
                        LiquidGlass.Draw(g,image,tag,tag,chip*.5f);
                        TextRenderer.DrawText(g,badge,small,tag,LiquidGlass.Foreground(image,tag),flags|TextFormatFlags.HorizontalCenter);
                        foreach (Control arrow in Controls)
                            if (ClientRectangle.Contains(arrow.Bounds))
                                LiquidGlass.Draw(g,image,arrow.Bounds,arrow.Bounds,arrow.Width*.5f);
                        using (var fill = new SolidBrush(accent)) {
                            g.FillEllipse(fill, pad, cy-side/2, side, side);
                        }
                        int cx = pad + side/2, t = side/5;
                        using (var fill = new SolidBrush(Ink.Canvas))
                            g.FillPolygon(fill, new[] { new Point(cx-t/2,cy-t), new Point(cx-t/2,cy+t), new Point(cx+t,cy) });
                        int x = 2*pad+side;
                        TextRenderer.DrawText(g, trailer.Title, title, new Rectangle(x,cy-side/2,Math.Max(1,Width-x-2*side-3*pad),side), Color.White, flags);
                    }
                    int mark = side*2/3;
                    for (int i=0; i<Trailers.Length; i++)
                        using (var fill = new SolidBrush(i == index ? accent : Color.FromArgb(164, 245, 251, 255)))
                            g.FillRectangle(fill, Width-pad-(Trailers.Length-i)*(mark+pad/2), pad+chip/2, mark, Math.Max(2, pad/3));
                }
                return image;
            }
            protected override void OnPaint(PaintEventArgs e) {
                if (SystemInformation.HighContrast) { base.OnPaint(e); return; }
                if (Width < 10 || Height < 10) return;
                var g = e.Graphics;
                PaintSlide(g);
                using (var pen = new Pen(Active ? Ink.Green : Color.FromArgb(98, 255, 255, 255), Active ? 2 : 1))
                    g.DrawRectangle(pen, 0, 0, Width-1, Height-1);
            }
            internal void PaintSlide(Graphics g) {
                var current = Slide(Index);
                if (clock.IsRunning) {
                    g.DrawImageUnscaled(Slide(old), 0, 0);
                    using (var alpha = new ImageAttributes()) {
                        float t = Math.Min(1, clock.ElapsedMilliseconds / 350f);
                        alpha.SetColorMatrix(new ColorMatrix { Matrix33 = t*t*(3-2*t) });
                        g.DrawImage(current, ClientRectangle, 0, 0, Width, Height, GraphicsUnit.Pixel, alpha);
                    }
                } else g.DrawImageUnscaled(current, 0, 0);
            }
        }
    }

    // Sample only the installer's own artwork. The lens bends the image near
    // the rim; the flat centre keeps type and icons sharp and stationary.
    internal static class LiquidGlass {
        private static GraphicsPath Outline(RectangleF r, float radius) {
            var path = new GraphicsPath();
            float d = Math.Max(1f, Math.Min(radius*2,Math.Min(r.Width,r.Height)));
            path.AddArc(r.Left,r.Top,d,d,180,90);
            path.AddArc(r.Right-d,r.Top,d,d,270,90);
            path.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);
            path.AddArc(r.Left,r.Bottom-d,d,d,90,90);
            path.CloseFigure();
            return path;
        }

        // Condense the backdrop before refraction. Reuse the same small
        // sample for all bands, with no full-window copies or compositor.
        internal static void Draw(Graphics g, Bitmap backdrop, Rectangle source, Rectangle area, float radius) {
            if (area.Width < 8 || area.Height < 8) return;
            int blur = Math.Max(3, (int)(radius*.32f));
            var state = g.Save();
            try {
                using (var sample = new Bitmap(Math.Max(2,area.Width/blur),Math.Max(2,area.Height/blur)))
                using (var edges = new ImageAttributes()) {
                    edges.SetWrapMode(WrapMode.TileFlipXY);
                    using (var small = Graphics.FromImage(sample)) {
                        small.InterpolationMode = InterpolationMode.HighQualityBilinear;
                        small.DrawImage(backdrop,new Rectangle(Point.Empty,sample.Size),source.X,source.Y,
                            source.Width,source.Height,GraphicsUnit.Pixel,edges);
                    }
                    g.InterpolationMode = InterpolationMode.Bilinear;
                    g.PixelOffsetMode = PixelOffsetMode.Half;
                    // Decreasing magnification towards the centre models a
                    // convex edge. Bands overlap so no unpainted seams appear.
                    int bevel = Math.Max(2,(int)(radius*.34f));
                    for (int i=0; i<=bevel; ++i) {
                        float t = 1-i/(float)bevel;
                        int bend = (int)Math.Round(radius*.72f*t*t);
                        var clip = g.Save();
                        using (var path = Outline(Rectangle.Inflate(area,-i,-i),radius-i))
                            g.SetClip(path,CombineMode.Intersect);
                        g.DrawImage(sample,Rectangle.Inflate(area,bend,bend),0,0,sample.Width,sample.Height,GraphicsUnit.Pixel,edges);
                        g.Restore(clip);
                    }
                }
            } finally { g.Restore(state); }
            Shine(g,area,radius,Color.White,false);
        }

        internal static void Shine(Graphics g, Rectangle area, float radius, Color tint, bool active) {
            if (area.Width < 4 || area.Height < 4) return;
            var state = g.Save();
            try {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                float stroke = Math.Max(1f, radius/20f);
                var rect = new RectangleF(area.X+stroke/2,area.Y+stroke/2,area.Width-stroke,area.Height-stroke);
                using (var outline = Outline(rect,radius))
                using (var light = new LinearGradientBrush(area,Color.White,Color.Transparent,75f))
                using (var edge = new LinearGradientBrush(area,Color.White,Color.Transparent,48f)) {
                    light.InterpolationColors = new ColorBlend {
                        Positions = new[] {0f,.35f,.78f,1f},
                        Colors = new[] {Color.FromArgb(active?98:62,Color.White),Color.FromArgb(active?50:17,tint),
                            Color.FromArgb(active?34:7,tint),Color.FromArgb(active?62:32,Color.White)}
                    };
                    edge.InterpolationColors = new ColorBlend {
                        Positions = new[] {0f,.28f,.61f,.9f,1f},
                        Colors = new[] {Color.White,Color.FromArgb(95,tint),Color.FromArgb(35,tint),
                            Color.FromArgb(164,tint),Color.White}
                    };
                    g.FillPath(light,outline);
                    using (var pen = new Pen(edge,stroke)) g.DrawPath(pen,outline);
                }
            } finally { g.Restore(state); }
        }

        // Measure the area occupied by the caption, not the entire panel.
        // On the sunset frame a single row can span both sky and mountains.
        internal static Color Foreground(Bitmap surface, Rectangle area) {
            int sum=0;
            for(int i=1;i<=5;i++) {
                Color c=surface.GetPixel(area.X+area.Width*i/6,area.Y+area.Height/2);
                sum+=54*c.R+183*c.G+19*c.B;
            }
            return sum >= 5*256*151 ? Ink.Canvas : Color.White;
        }
    }

    // The scene composites these fixed lenses once per landscape. Hover,
    // keyboard focus and the current labels remain independent native controls.
    internal interface ISceneGlass {
        float GlassRadius { get; }
    }

    public sealed class SceneButton : System.Windows.Forms.Button, ISceneGlass {
        float ISceneGlass.GlassRadius { get { return Height*.48f; } }
        public SceneButton() {
            DoubleBuffered = ResizeRedraw = true;
            FlatStyle=FlatStyle.Flat; FlatAppearance.BorderSize=0;
            Cursor=Cursors.Hand; UseMnemonic=false;
        }
        protected override void OnPaint(PaintEventArgs e) {
            var scene = Parent as AfterglowScene;
            if (SystemInformation.HighContrast || scene == null) { base.OnPaint(e); return; }
            var frame = scene.CurrentFrame();
            if (frame == null || Width < 8 || Height < 8) return;
            var g=e.Graphics;
            g.DrawImage(frame,ClientRectangle,Bounds,GraphicsUnit.Pixel);

            if ((Focused && ShowFocusCues) || ClientRectangle.Contains(PointToClient(Cursor.Position)))
                LiquidGlass.Shine(g,ClientRectangle,Height*.48f,Ink.Cyan,true);
            TextRenderer.DrawText(g,Text,Font,ClientRectangle,Color.White,TextFormatFlags.NoPrefix |
                TextFormatFlags.VerticalCenter | TextFormatFlags.HorizontalCenter | TextFormatFlags.EndEllipsis);
        }
    }

    public sealed class SetupLinks : System.Windows.Forms.Panel, ISceneGlass {
        float ISceneGlass.GlassRadius { get { return Math.Min(Height*.22f,Font.Height*1.35f); } }
        private Bitmap glass;
        private Rectangle sampled;
        private Size sceneSize;
        private int revision = -1;
        public SetupLinks(string language) {
            bool ru = language == "ru";
            AccessibleName = ru ? "Полезные ссылки" : "Useful links";
            AccessibleRole = AccessibleRole.Grouping;
            DoubleBuffered = ResizeRedraw = true;
            BackColor = Color.Transparent;
            Controls.Add(new Shortcut("FAQ", "https://capri-core.com/#faq", "\uE897", Ink.Cyan));
            Controls.Add(new Shortcut(ru ? "Подбор модели" : "Model guide", "https://capri-core.com/#install/configurator", "\uE950", Ink.Yellow));
            Controls.Add(new Shortcut("Discord", "https://discord.gg/capricore", "\uE8F2", Color.FromArgb(179, 178, 255)));
        }
        protected override void OnLayout(LayoutEventArgs e) {
            base.OnLayout(e);
            int pad = Math.Max(1, Math.Min(Height/10,Font.Height*2/3));
            int gap = Math.Max(1, Font.Height/6);
            int space = Height-2*pad+gap;
            for (int i=0; i<Controls.Count; i++)
                Controls[i].SetBounds(pad,pad+i*space/3,Width-2*pad,(i+1)*space/3-i*space/3-gap);
        }
        protected override void Dispose(bool disposing) {
            if (disposing && glass != null) glass.Dispose();
            base.Dispose(disposing);
        }
        protected override void OnPaintBackground(PaintEventArgs e) {
            PaintGlass(e.Graphics, ClientRectangle);
        }
        // Cache one opaque composite per scene frame. A hovering shortcut
        // repaints just its own crop, including pixels behind every glyph.
        private void PaintGlass(Graphics g, Rectangle crop) {
            var scene = Parent as AfterglowScene;
            if (scene == null || Width < 1 || Height < 1 || SystemInformation.HighContrast) {
                g.Clear(SystemInformation.HighContrast ? SystemColors.Window : Ink.Canvas);
                return;
            }
            if (glass == null || sampled != Bounds || sceneSize != scene.ClientSize || revision != scene.Revision) {
                var frame = scene.CurrentFrame();
                if (frame == null) { g.Clear(Ink.Canvas); return; }
                if (glass == null || glass.Size != Size) {
                    if (glass != null) glass.Dispose();
                    glass = new Bitmap(Width, Height, PixelFormat.Format32bppRgb);
                }
                BuildGlass(frame);
                sampled = Bounds;
                sceneSize = scene.ClientSize;
                revision = scene.Revision;
            }
            g.DrawImage(glass, new Rectangle(Point.Empty,crop.Size), crop, GraphicsUnit.Pixel);
        }
        private void BuildGlass(Bitmap frame) {
            using (var surface = Graphics.FromImage(glass)) {
                surface.DrawImage(frame,ClientRectangle,Bounds,GraphicsUnit.Pixel);

                using (var line = new Pen(Color.FromArgb(78,255,255,255)))
                    for (int i=1; i<Controls.Count; i++)
                        surface.DrawLine(line,Font.Height*2,Controls[i].Top-2,Width-Font.Height*2,Controls[i].Top-2);
            }
            foreach (Shortcut item in Controls)
                if (ClientRectangle.Contains(item.Bounds) && item.Width > 0 && item.Height > 0)
                    item.MeasureContrast(glass);
        }
        private sealed class Shortcut : MediaLink {
            private readonly string glyph;
            private readonly Color tint;
            private Color labelInk = Color.White, symbolInk, arrowInk = Color.White;
            private int PaddingX { get { return Math.Max(1,Font.Height/2); } }
            private int IconSize { get { return Math.Min(Height-2,Font.Height*2); } }
            private int LabelX { get { return 2*PaddingX+IconSize; } }
            private int labelWidth;
            internal void MeasureContrast(Bitmap glass) {
                if (Width <= 2*LabelX || Height < 4) return;
                if (labelWidth == 0) labelWidth = TextRenderer.MeasureText(Text,Font,Size.Empty,
                    TextFormatFlags.NoPadding | TextFormatFlags.SingleLine).Width;
                labelInk = LiquidGlass.Foreground(glass,new Rectangle(Left+LabelX,Top,Math.Min(Width-2*LabelX,labelWidth),Height));
                symbolInk = LiquidGlass.Foreground(glass,new Rectangle(Left+PaddingX,Top,IconSize,Height));
                arrowInk = LiquidGlass.Foreground(glass,new Rectangle(Right-PaddingX-IconSize,Top,IconSize,Height));
            }
            internal Shortcut(string text, string address, string symbol, Color color) : base(text, address) {
                glyph = symbol; tint = color;
            }
            protected override void OnPaintBackground(PaintEventArgs e) {
                if (SystemInformation.HighContrast) base.OnPaintBackground(e);
            }
            protected override void OnPaint(PaintEventArgs e) {
                if (SystemInformation.HighContrast) { base.OnPaint(e); return; }
                var g = e.Graphics;
                var links = Parent as SetupLinks;
                if (links == null) return;
                links.PaintGlass(g,Bounds);
                bool active = Active;
                if (active) LiquidGlass.Shine(g,ClientRectangle,Height*.43f,tint,true);
                Color icon = symbolInk == Ink.Canvas ? Ink.Canvas : tint;
                int pad = PaddingX, size = IconSize;
                var flags = TextFormatFlags.NoPadding | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix |
                    TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis;
                using (var icons = new Font("Segoe MDL2 Assets",Font.Size*1.35f,FontStyle.Regular,GraphicsUnit.Pixel)) {
                    TextRenderer.DrawText(g, glyph, icons, new Rectangle(pad,0,size,Height), icon, flags | TextFormatFlags.HorizontalCenter);
                    TextRenderer.DrawText(g, "\uE8A7", icons, new Rectangle(Width-pad-size,0,size,Height), active && arrowInk == Color.White ? tint : arrowInk, flags | TextFormatFlags.HorizontalCenter);
                }
                var label = new Rectangle(LabelX,0,Math.Max(1,Width-2*LabelX),Height);
                if (labelInk == Color.White) {
                    var shadow = label;
                    shadow.Offset(0,1);
                    TextRenderer.DrawText(g,Text,Font,shadow,Color.FromArgb(52,36,49),flags);
                }
                TextRenderer.DrawText(g, Text, Font, label, labelInk, flags);
            }
        }
    }

    // The setup thread owns all wizard controls. A second STA paints only this
    // small loading window so hardware discovery cannot freeze its message loop.
    public sealed class SetupLoading : IDisposable {
        private readonly Thread thread;
        private volatile int complete,total;
        private volatile bool stopping;
        private volatile bool cancelled;
        public bool Cancelled {get{return cancelled;}}
        public string Error {get;private set;}
        public void Advance(int done,int count){total=count;complete=done;}
        public SetupLoading(string root,string language,int dpi,string verificationImage) {
            thread = new Thread(new ThreadStart(delegate {
                try { ShowLoading(root,language,dpi,verificationImage); }
                catch(Exception ex){Error=ex.GetType().Name;}
            }));
            thread.IsBackground=true;
            thread.SetApartmentState(ApartmentState.STA);
            thread.Start();
        }
        private void ShowLoading(string root,string language,int dpi,string verificationImage) {
            bool ru=language.StartsWith("ru",StringComparison.OrdinalIgnoreCase);
            var area=Screen.FromPoint(Cursor.Position).WorkingArea;
            float scale=Math.Min(dpi/96f,Math.Min(area.Width/464f,area.Height/170f));
            Func<int,int> d=delegate(int n){return (int)Math.Round(n*scale);};
            using(var window=new Form())
            using(var timer=new System.Windows.Forms.Timer())
            using(var icon=new Icon(Path.Combine(root,"assets","default","app.ico")))
            using(var logo=Image.FromFile(Path.Combine(root,"assets","default","brand","capricore-wordmark.png")))
            using(var font=new Font("Segoe UI",13*scale,FontStyle.Regular,GraphicsUnit.Pixel)){
                window.FormBorderStyle=FormBorderStyle.None;
                window.AutoScaleMode=AutoScaleMode.None;
                window.StartPosition=FormStartPosition.Manual;
                window.ClientSize=new Size(d(422),d(132));
                window.Location=new Point(area.Left+(area.Width-window.Width)/2,area.Top+(area.Height-window.Height)/2);
                TaskbarIcon.Attach(window,icon);window.Text="CapriCore Setup";
                window.Font=font;window.BackColor=Ink.Canvas;window.ForeColor=Ink.Text;
                SetupWindow.DragFrom(window);
                var brand=new PictureBox{Image=logo,SizeMode=PictureBoxSizeMode.Zoom};
                brand.SetBounds(d(26),d(21),d(166),d(30));
                window.Controls.Add(brand);SetupWindow.DragFrom(brand);
                var close=new System.Windows.Forms.Button{Text="×",FlatStyle=FlatStyle.Flat,AccessibleName=ru?"Закрыть":"Close"};
                close.FlatAppearance.BorderSize=0;
                close.SetBounds(d(371),d(13),d(36),d(36));
                close.Click+=delegate {window.Close();};
                window.Controls.Add(close);window.CancelButton=close;
                var line=new System.Windows.Forms.Label{TextAlign=ContentAlignment.MiddleLeft};
                line.SetBounds(d(26),d(62),d(370),d(28));window.Controls.Add(line);
                var track=new System.Windows.Forms.Panel{BackColor=Ink.Line};
                track.SetBounds(d(26),d(99),d(370),d(4));window.Controls.Add(track);
                var bar=new System.Windows.Forms.Panel{BackColor=Ink.Green};track.Controls.Add(bar);
                bool captured=false;
                timer.Interval=30;
                timer.Tick+=delegate {
                    if(stopping){window.Close();return;}
                    int n=total, done=complete;
                    string msg=n>0?(ru?"Подготавливаем страницы":"Preparing setup pages")+"   "+done+" / "+n:
                        (ru?"Подготавливаем установку…":"Preparing setup…");
                    if(line.Text!=msg)line.Text=msg;
                    int span=track.Width/4;
                    int offset=(int)((1+Math.Sin(Environment.TickCount/350.0))*(track.Width-span)/2);
                    if(n>0)bar.SetBounds(0,0,track.Width*done/n,track.Height);
                    else bar.SetBounds(ProgressBar.MotionAllowed()?offset:0,0,span,track.Height);
                    if(!captured && !String.IsNullOrEmpty(verificationImage)){
                        captured=true;
                        using(var snapshot=new Bitmap(window.Width,window.Height)){
                            window.DrawToBitmap(snapshot,window.ClientRectangle);
                            snapshot.Save(verificationImage,System.Drawing.Imaging.ImageFormat.Png);
                        }
                    }
                };
                window.FormClosing+=delegate{if(!stopping)cancelled=true;};
                if(!stopping){timer.Start();Application.Run(window);}
            }
        }
        public void Dispose(){stopping=true;thread.Join(1500);}
    }
}
