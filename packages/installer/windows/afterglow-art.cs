// SPDX-License-Identifier: GPL-3.0-only
// Native rendering of the setup concept. The installer owns all state and wording.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Windows.Forms;

namespace Capri.Setup.Cyberpunk {
    public static class AfterglowArt {
        public static string Directory { get; set; }
        internal static readonly Color Canvas = Color.FromArgb(11, 16, 21);
        internal static readonly Color Accent = Color.FromArgb(0, 247, 106);

        internal static Bitmap Load(string asset, string fallback = null) {
            string path = String.IsNullOrEmpty(Directory) || asset == null ? null : Path.Combine(Directory, asset + ".png");
            if (!File.Exists(path)) path = fallback;
            if (!File.Exists(path)) return null;
            // Detach from the file so that the setup host can remove its payload on exit.
            using (var original = Image.FromFile(path)) return new Bitmap(original);
        }

        internal static void Gradient(Graphics g, Rectangle area, float angle, Color[] colors, float[] stops) {
            using (var brush = new LinearGradientBrush(area, colors[0], colors[colors.Length - 1], angle)) {
                brush.InterpolationColors = new ColorBlend { Colors = colors, Positions = stops };
                g.FillRectangle(brush, area);
            }
        }
    }

    // Keep a real radio group so assistive technologies see names, focus and checked states.
    public sealed class CharacterCards : Control {
        private int selected;
        public string SpriteCaption { get; set; }
        public string ModelCaption { get; set; }
        public event EventHandler SelectedIndexChanged;

        public CharacterCards() {
            AccessibleRole = AccessibleRole.Grouping;
            TabStop = false;
            SetStyle(ControlStyles.Selectable, false);
            BackColor = AfterglowArt.Canvas;
            SpriteCaption = "2D";
            ModelCaption = "3D";
        }

        public void Initialize(string[] labels, string[] paths, int initial) {
            if (labels.Length < 1 || labels.Length != paths.Length) throw new ArgumentException("Invalid character choices.");
            SuspendLayout();
            try {
                while (Controls.Count > 0) Controls[0].Dispose();
                selected = Math.Max(0, Math.Min(initial, labels.Length - 1));
                for (int i = 0; i < labels.Length; ++i) {
                    var card = new Portrait(labels[i], paths[i], SpriteCaption, ModelCaption);
                    card.TabIndex = i;
                    Controls.Add(card);
                    card.Checked = i == selected;
                    card.CheckedChanged += OnChoice;
                }
                AccessibleDescription = labels[selected];
            } finally { ResumeLayout(true); }
        }

        private void OnChoice(object sender, EventArgs e) {
            var card = (Portrait)sender;
            if (!card.Checked || selected == card.TabIndex) return;
            selected = card.TabIndex;
            AccessibleDescription = card.Text;
            if (SelectedIndexChanged != null) SelectedIndexChanged(this, EventArgs.Empty);
        }

        public int SelectedIndex {
            get { return selected; }
            set {
                if (value < 0 || value >= Controls.Count) throw new ArgumentOutOfRangeException("value");
                ((Portrait)Controls[value]).Checked = true;
            }
        }
        public void MoveSelection(int step) {
            int n = Controls.Count;
            if (n > 1) SelectedIndex = ((selected + step % n) + n) % n;
        }
        protected override bool ProcessCmdKey(ref Message msg, Keys keyData) {
            if (Controls.Count == 0) return base.ProcessCmdKey(ref msg, keyData);
            int direction = RightToLeft == RightToLeft.Yes ? -1 : 1;
            switch (keyData) {
                case Keys.Left: MoveSelection(-direction); break;
                case Keys.Right: MoveSelection(direction); break;
                case Keys.Up: MoveSelection(-1); break;
                case Keys.Down: MoveSelection(1); break;
                case Keys.Home: SelectedIndex = 0; break;
                case Keys.End: SelectedIndex = Controls.Count - 1; break;
                default: return base.ProcessCmdKey(ref msg, keyData);
            }
            Controls[selected].Focus();
            return true;
        }
        protected override void OnLayout(LayoutEventArgs e) {
            base.OnLayout(e);
            int count = Controls.Count;
            if (count < 1) return;
            int gap = Math.Min(Width / 51, Height / 16);
            int span = Width + gap;
            for (int i = 0; i < count; ++i) {
                int slot = RightToLeft == RightToLeft.Yes ? count - 1 - i : i;
                int x = slot * span / count;
                Controls[i].SetBounds(x, 0, (slot + 1) * span / count - x - gap, Height);
            }
        }

        private sealed class Portrait : System.Windows.Forms.RadioButton {
            private readonly Bitmap image;
            private readonly bool johnny;
            private readonly string caption;
            private bool hovered;
            internal Portrait(string label, string path, string spriteCaption, string modelCaption) {
                SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                    ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
                AutoSize = false;
                Cursor = Cursors.Hand;
                AccessibleName = Text = label;
                string id = String.IsNullOrEmpty(path) ? label : Path.GetFileNameWithoutExtension(path);
                johnny = id.Equals("johnny", StringComparison.OrdinalIgnoreCase) || id == "Johnny Silverhand";
                bool capri = id.Equals("capri", StringComparison.OrdinalIgnoreCase);
                caption = johnny ? modelCaption : capri ? spriteCaption : "";
                AccessibleDescription = caption;
                image = AfterglowArt.Load(johnny ? "john" : capri ? "hero" : null, path);
            }
            protected override void Dispose(bool disposing) {
                if (disposing && image != null) image.Dispose();
                base.Dispose(disposing);
            }
            protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hovered = true; Invalidate(); }
            protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hovered = false; Invalidate(); }

            private void PaintScene(Graphics g) {
                float w = Width, h = Height;
                var hot = johnny ? Color.FromArgb(32, 252, 240) : Color.FromArgb(255, 0, 74);
                var cold = johnny ? Color.FromArgb(7, 20, 30) : Color.FromArgb(29, 12, 26);
                AfterglowArt.Gradient(g, ClientRectangle, 66, new[] {
                    cold, johnny ? Color.FromArgb(9, 79, 88) : Color.FromArgb(140, 16, 51), Color.FromArgb(6, 9, 14)
                }, new[] { 0f, .43f, 1f });
                using (var beam = new LinearGradientBrush(ClientRectangle, Color.FromArgb(0, hot), hot, 68f)) {
                    beam.InterpolationColors = new ColorBlend {
                        Colors = new[] { Color.FromArgb(0, hot), Color.FromArgb(125, hot), Color.FromArgb(44, hot), Color.FromArgb(0, hot) },
                        Positions = new[] { 0f, .54f, .546f, 1f }
                    };
                    g.FillPolygon(beam, new[] { new PointF(0, .75f*h), new PointF(w, 0), new PointF(w, .52f*h), new PointF(0, .87f*h) });
                }
                using (var ray = new Pen(Color.FromArgb(105, hot), Math.Max(1f, h / 160f)))
                    g.DrawLine(ray, 0, h * .77f, w, h * .02f);
                if (image != null) {
                    float height = Math.Min(h, w * .79f) * (johnny ? 1.28f : .92f) * (hovered ? 1.026f : 1f);
                    float width = height * image.Width / image.Height;
                    float top = h * (johnny ? .55f : .49f) - height / 2;
                    g.DrawImage(image, w * (johnny ? .51f : .53f) - width / 2, top, width, height);
                }
                AfterglowArt.Gradient(g, ClientRectangle, 90, new[] {
                    Color.FromArgb(0, 7, 11, 16), Color.FromArgb(0, 7, 11, 16),
                    Color.FromArgb(166, 8, 11, 16), Color.FromArgb(7, 11, 16)
                }, new[] { 0f, .54f, .82f, 1f });
            }

            private void PaintLabels(Graphics g, float scale, bool rtl) {
                float d = 27 * scale;
                float x = rtl ? Width - 19 * scale - d : 19 * scale, y = 18 * scale;
                using (var fill = new SolidBrush(Checked ? AfterglowArt.Accent : Color.FromArgb(102, 5, 9, 20)))
                    g.FillEllipse(fill, x, y, d, d);
                using (var pen = new Pen(Checked ? AfterglowArt.Canvas : Color.FromArgb(128, 192, 208, 220), scale * (Checked ? 2.8f : 1.6f))) {
                    if (Checked) g.DrawLines(pen, new[] { new PointF(x + .24f*d, y + .49f*d), new PointF(x + .43f*d, y + .68f*d), new PointF(x + .76f*d, y + .32f*d) });
                    else g.DrawEllipse(pen, x, y, d, d);
                }
                var flags = TextFormatFlags.NoPadding | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix |
                    TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
                if (rtl) flags |= TextFormatFlags.RightToLeft | TextFormatFlags.Right;
                int pad = (int)(25 * scale), line = (int)(23 * scale);
                int mid = Height - (int)(70 * scale);
                var tint = johnny ? Color.FromArgb(76, 255, 229) : Color.FromArgb(255, 116, 149);
                if (!String.IsNullOrEmpty(caption)) {
                    int start = rtl ? Width - pad : pad;
                    using (var pen = new Pen(tint, 2 * scale)) g.DrawLine(pen, start, mid, start + (rtl ? -16 : 16) * scale, mid);
                    using (var sub = new Font(Font.FontFamily, 12 * scale, FontStyle.Bold, GraphicsUnit.Pixel))
                        TextRenderer.DrawText(g, caption.ToUpperInvariant(), sub, new Rectangle(pad + line, mid - line/2, Width - 2 * (pad + line), line), tint, flags);
                }
                using (var title = new Font(Font.FontFamily, 32 * scale, FontStyle.Bold, GraphicsUnit.Pixel))
                    TextRenderer.DrawText(g, Text, title, new Rectangle(pad, Height - (int)(61 * scale), Width - 2 * pad, (int)(42 * scale)), Color.White, flags);
            }

            protected override void OnPaint(PaintEventArgs e) {
                if (Width < 20 || Height < 20) return;
                Graphics g = e.Graphics;
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                float s = Math.Min(Width / 490f, Height / 310f), cut = 22 * s, corner = 12 * s;
                bool rtl = RightToLeft == RightToLeft.Yes;
                using (var path = new GraphicsPath()) {
                    path.AddArc(s, s, corner, corner, 180, 90);
                    path.AddArc(Width - s - corner, s, corner, corner, 270, 90);
                    path.AddLine(Width - s, Height - s - cut, Width - s - cut, Height - s);
                    path.AddArc(s, Height - s - corner, corner, corner, 90, 90);
                    path.CloseFigure();
                    if (rtl) using (var mirror = new Matrix(-1, 0, 0, 1, Width, 0)) path.Transform(mirror);
                    var state = g.Save();
                    g.SetClip(path, CombineMode.Intersect);
                    PaintScene(g);
                    g.Restore(state);
                    PaintLabels(g, s, rtl);
                    Color outline = Checked ? AfterglowArt.Accent : hovered ? Color.LightSlateGray : Color.FromArgb(51, 64, 75);
                    using (var pen = new Pen(outline, Math.Max(1, (Checked ? 2 : 1) * s))) g.DrawPath(pen, path);
                }
                if (Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(g, Rectangle.Inflate(ClientRectangle, -8, -8), Color.White, BackColor);
            }
        }
    }

    // Draw the scene as the panel background so transparent native labels inherit it.
    // Cache one composed frame for all labels and only rebuild when its pixels change.
    public sealed class AfterglowScene : System.Windows.Forms.Panel {
        private Bitmap character, frame;
        private int[] valley, dusk, mixed;
        private readonly Timer transition = new Timer { Interval = 30 };
        private readonly Stopwatch elapsed = new Stopwatch();
        private string characterId = "capri", mode = "install", pose;
        private int barY, night, targetNight, fromNight;
        private double progress, duration;
        private bool paused, dirty = true;

        public AfterglowScene() {
            DoubleBuffered = ResizeRedraw = true;
            BackColor = AfterglowArt.Canvas;
            transition.Tick += AnimateNight;
        }
        protected override void OnControlAdded(ControlEventArgs e) {
            base.OnControlAdded(e);
            if (!(e.Control is ISceneGlass)) return;
            e.Control.LocationChanged += GlassChanged;
            e.Control.SizeChanged += GlassChanged;
            e.Control.VisibleChanged += GlassChanged;
            e.Control.FontChanged += GlassChanged;
            ResetArt();
        }
        protected override void OnControlRemoved(ControlEventArgs e) {
            if (e.Control is ISceneGlass) {
                e.Control.LocationChanged -= GlassChanged;
                e.Control.SizeChanged -= GlassChanged;
                e.Control.VisibleChanged -= GlassChanged;
                e.Control.FontChanged -= GlassChanged;
                if (!Disposing) ResetArt();
            }
            base.OnControlRemoved(e);
        }
        private void GlassChanged(object sender, EventArgs e) {
            if (!Disposing && Visible) ResetArt();
        }
        public string CharacterId {
            get { return characterId; }
            set { if (characterId != value) { characterId = value; ResetArt(); } }
        }
        public string Mode {
            get { return mode; }
            set { if (mode != value) { mode = value; ResetArt(); } }
        }
        public int BarY {
            get { return barY; }
            set { if (barY != value) { barY = value; ResetArt(); } }
        }
        public bool Paused {
            get { return paused; }
            set {
                if (paused == value) return;
                paused = value;
                if (paused) StopTransition();
                else UpdateNight();
            }
        }
        public double Progress {
            get { return progress; }
            set { progress = Math.Max(0, Math.Min(value, 100)); if (!paused) UpdateNight(); }
        }
        private void UpdateNight() {
            int next = (int)Math.Round(Math.Max(0, Math.Min(1, (progress - 38) / 49)) * 255);
            if (next == targetNight && (transition.Enabled || night == next)) return;
            targetNight = next;
            if (night == next || !CanAnimate()) { FinishTransition(); return; }
            // Progress events often arrive in bursts. Interpolate from what is
            // currently visible, never from the previous event's destination.
            fromNight = night;
            duration = 330 + 1100 * Math.Abs(targetNight-fromNight)/255.0;
            elapsed.Restart();
            transition.Start();
        }
        private bool CanAnimate() {
            var form = FindForm();
            return IsHandleCreated && Visible && form != null && form.WindowState != FormWindowState.Minimized &&
                ProgressBar.MotionAllowed();
        }
        private void AnimateNight(object sender, EventArgs e) {
            if (paused) { StopTransition(); return; }
            double t = elapsed.Elapsed.TotalMilliseconds/duration;
            if (t >= 1 || !CanAnimate()) { FinishTransition(); return; }
            int next = (int)Math.Round(fromNight + (targetNight-fromNight)*t*(2-t));
            if (next != night) { night = next; RefreshArt(); }
        }
        private void StopTransition() { transition.Stop(); elapsed.Reset(); }
        private void FinishTransition() {
            StopTransition();
            if (night != targetNight) { night = targetNight; RefreshArt(); }
        }
        protected override void OnVisibleChanged(EventArgs e) {
            base.OnVisibleChanged(e);
            if (!Visible) {
                if (transition.Enabled) FinishTransition();
                // Cached native pages survive back/next. Do not retain large
                // pixel buffers after leaving the progress or recovery screen.
                valley = dusk = mixed = null;
                if (frame != null) { frame.Dispose(); frame = null; }
            }
        }
        private void ResetArt() {
            valley = dusk = null;
            RefreshArt();
        }
        internal int Revision { get; private set; }
        private void RefreshArt() {
            Revision++;
            dirty = true;
            Invalidate();
            // Keep opaque UI, especially the trailer and real download bar,
            // independent from the background frame rate.
            foreach (Control child in Controls)
                if (child.Visible && (child.BackColor.A < 255 || child is ISceneGlass)) child.Invalidate(true);
        }
        protected override void Dispose(bool disposing) {
            if (disposing) {
                transition.Dispose();
                valley = dusk = mixed = null;
                if (frame != null) frame.Dispose();
                if (character != null) character.Dispose();
            }
            base.Dispose(disposing);
        }
        protected override void OnPaintBackground(PaintEventArgs e) {
            var image = CurrentFrame();
            if (image != null) e.Graphics.DrawImageUnscaled(image, 0, 0);
        }
        // A child can request a repaint before its parent. Share the actual
        // frame rather than recursively painting transparent WinForms controls.
        internal Bitmap CurrentFrame() {
            if (ClientSize.Width <= 0 || ClientSize.Height <= 0) return null;
            if (frame == null || frame.Size != ClientSize) {
                if (frame != null) frame.Dispose();
                frame = new Bitmap(ClientSize.Width, ClientSize.Height, PixelFormat.Format32bppRgb);
                valley = dusk = mixed = null;
                dirty = true;
            }
            if (dirty) {
                Render();
                dirty = false;
            }
            return frame;
        }
        // Cache both complete scenes, including shading and pose, once per size.
        private int[] Landscape(string key) {
            var pixels = new int[ClientSize.Width*ClientSize.Height];
            using (var layer = new Bitmap(ClientSize.Width, ClientSize.Height, PixelFormat.Format32bppRgb)) {
                using (var resized = Graphics.FromImage(layer))
                using (var source = AfterglowArt.Load(key)) {
                    resized.Clear(BackColor);
                    if (source != null) {
                        float scale = Math.Max(ClientSize.Width / (float)source.Width, ClientSize.Height / (float)source.Height);
                        float w = ClientSize.Width / scale, h = ClientSize.Height / scale;
                        using (var settings = new ImageAttributes()) {
                            resized.InterpolationMode = InterpolationMode.HighQualityBilinear;
                            settings.SetWrapMode(WrapMode.TileFlipXY);
                            resized.DrawImage(source, ClientRectangle, (source.Width-w)/2, (source.Height-h)/2, w, h, GraphicsUnit.Pixel, settings);
                        }
                    }
                    RenderForeground(resized);
                    // Both endpoints use the same lens geometry. The normal
                    // day/night blend then also interpolates the refraction.
                    if (!SystemInformation.HighContrast) {
                        foreach (Control child in Controls) {
                            var lens = child as ISceneGlass;
                            if (lens != null && child.Visible && ClientRectangle.Contains(child.Bounds))
                                LiquidGlass.Draw(resized,layer,child.Bounds,child.Bounds,lens.GlassRadius);
                        }
                    }
                }
                var data = layer.LockBits(ClientRectangle, ImageLockMode.ReadOnly, layer.PixelFormat);
                try { Marshal.Copy(data.Scan0, pixels, 0, pixels.Length); }
                finally { layer.UnlockBits(data); }
            }
            return pixels;
        }
        private void Render() {
            int blend = mode == "finish" ? 255 : night;
            if (valley == null && blend < 255) valley = Landscape("valley");
            if (dusk == null && blend > 0) dusk = Landscape("dusk");
            int[] pixels = blend == 0 ? valley : dusk;
            if (blend > 0 && blend < 255) {
                if (mixed == null) mixed = new int[valley.Length];
                // 8-bit fixed-point RGB blend. Red and blue share an operation
                // because each 8-bit component has 8 spare bits for the weight.
                int w = 256-blend;
                const int rb = 0xFF00FF, green = 0xFF00;
                unchecked {
                    for (int i=0; i<mixed.Length; ++i) {
                        int a = valley[i], b = dusk[i];
                        int rbMix = ((a & rb)*w + (b & rb)*blend) >> 8;
                        int gMix = ((a & green)*w + (b & green)*blend) >> 8;
                        mixed[i] = (rbMix & rb) | (gMix & green);
                    }
                }
                pixels = mixed;
            }
            var data = frame.LockBits(ClientRectangle, ImageLockMode.WriteOnly, frame.PixelFormat);
            try { Marshal.Copy(pixels, 0, data.Scan0, pixels.Length); }
            finally { frame.UnlockBits(data); }
        }
        private void RenderForeground(Graphics g) {
            bool finished = mode == "finish", error = mode == "recovery";
            if (finished || error) {
                AfterglowArt.Gradient(g, ClientRectangle, 90, new[] {
                    Color.FromArgb(0, 7, 11, 16), Color.FromArgb(0, 7, 11, 16), Color.FromArgb(186, 7, 11, 16)
                }, new[] { 0f, .45f, 1f });
                AfterglowArt.Gradient(g, ClientRectangle, 0, new[] {
                    Color.FromArgb(230, 4, 8, 15), Color.FromArgb(140, 11, 12, 26),
                    Color.FromArgb(0, 4, 8, 15), Color.FromArgb(0, 4, 8, 15)
                }, new[] { 0f, .43f, .8f, 1f });
            } else {
                AfterglowArt.Gradient(g, ClientRectangle, 90, new[] {
                    Color.FromArgb(0, 7, 11, 18), Color.FromArgb(0, 7, 11, 18), Color.FromArgb(64, 7, 11, 18),
                    Color.FromArgb(234, 8, 11, 18), Color.FromArgb(7, 11, 16)
                }, new[] { 0f, .26f, .6f, .83f, 1f });
            }
            bool johnny = characterId == "johnny";
            if (error || (!johnny && characterId != "capri")) return;
            string key = finished ? (johnny ? "floor" : "pose-sit-floor") : (johnny ? "sleepj" : "sleep");
            if (pose != key) {
                if (character != null) character.Dispose();
                character = AfterglowArt.Load(key);
                pose = key;
            }
            if (character == null) return;
            float w = ClientSize.Width, h = ClientSize.Height;
            float area = finished ? (johnny ? .38f : .41f) : .188f;
            // The wizard always places captions in the left portion of this
            // panel. RTL changes their text alignment, not their layout bounds.
            float center = finished ? (johnny ? .74f : .765f) : .761f;
            float scale = Math.Min(w * area / character.Width, h * (finished ? .88f : .18f) / character.Height);
            float width = character.Width * scale, height = character.Height * scale;
            float x = w * center - width / 2;
            float y = finished ? h * .5f - height * .46f : (barY > 0 ? barY : h * .868f) - height + h * .006f;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.DrawImage(character, x, y, width, height);
        }
    }
}
