// SPDX-License-Identifier: GPL-3.0-only
// Shared native presentation only. No installer decisions, persistence or input synthesis.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Capri.Setup.Cyberpunk {
    // The setup and update windows live in dedicated PowerShell processes.
    // Keep class icons alive across the splash/wizard handoff so the shell
    // also has a fallback while the UI thread is busy and cannot answer WM_GETICON.
    public static class TaskbarIcon {
        [DllImport("user32.dll", EntryPoint="SetClassLongPtrW")]
        private static extern IntPtr SetClassLongPtr(IntPtr window, int index, IntPtr value);
        [DllImport("user32.dll", EntryPoint="SetClassLongW")]
        private static extern uint SetClassLong(IntPtr window, int index, IntPtr value);
        private const int LargeIcon = -14, SmallIcon = -34;
        private static readonly object Gate = new object();
        private static Icon large, small;
        private static void Set(IntPtr window, int index, Icon icon) {
            if (IntPtr.Size == 8) SetClassLongPtr(window, index, icon.Handle);
            else SetClassLong(window, index, icon.Handle);
        }
        public static void Attach(Form form, Icon icon) {
            lock (Gate) {
                if (large == null) {
                    large = (Icon)icon.Clone();
                    small = new Icon(icon, SystemInformation.SmallIconSize);
                }
            }
            form.Icon = icon;
            EventHandler apply = delegate {
                Set(form.Handle, LargeIcon, large);
                Set(form.Handle, SmallIcon, small);
            };
            form.HandleCreated += apply;
            if (form.IsHandleCreated) apply(form, EventArgs.Empty);
        }
    }

    internal static class Ink {
        internal static Color Green = Color.FromArgb(0,248,120);
        internal static bool Setup;
        private const int ChangeUiStateMessage = 0x0127;
        private const int HideFocusCue = (1 << 16) | 1; // UISF_HIDEFOCUS | UIS_SET
        [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);

        internal static Color Canvas = Color.FromArgb(7, 19, 28);
        internal static Color Surface = Color.FromArgb(11, 29, 41);
        internal static Color Raised = Color.FromArgb(15, 38, 51);
        internal static Color Line = Color.FromArgb(37, 75, 88);
        internal static Color Text = Color.FromArgb(223, 239, 241);
        internal static Color Muted = Color.FromArgb(142, 172, 186);
        internal static readonly Color Cyan = Color.FromArgb(109, 247, 242);
        internal static readonly Color Red = Color.FromArgb(255, 69, 108);
        internal static readonly Color Yellow = Color.FromArgb(255, 196, 94);
        internal static readonly Color Disabled = Color.FromArgb(87, 115, 130);
        // The existing wizard explicitly scales pixel fonts and control bounds.
        // Graphics.DpiX can remain 96 in its synthetic-DPI verification mode.
        internal static float LayoutScale = 1f;
        internal static float Scale(Graphics g) { return LayoutScale; }
        internal static GraphicsPath Cut(RectangleF r, float cut) {
            GraphicsPath path = new GraphicsPath();
            cut = Math.Min(cut, Math.Min(r.Width, r.Height) / 3f);
            path.AddPolygon(new PointF[] {
                new PointF(r.Left, r.Top), new PointF(r.Right, r.Top),
                new PointF(r.Right, r.Bottom - cut), new PointF(r.Right - cut, r.Bottom),
                new PointF(r.Left, r.Bottom)
            });
            path.CloseFigure(); return path;
        }
        internal static TextFormatFlags Flags(Control c, bool wrap, bool keyboardCues = false) {
            TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.VerticalCenter;
            flags |= wrap ? TextFormatFlags.WordBreak : TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis;
            if (c.RightToLeft == RightToLeft.Yes) flags |= TextFormatFlags.RightToLeft | TextFormatFlags.Right;
            if (!keyboardCues) flags |= TextFormatFlags.HidePrefix;
            return flags;
        }
        internal static void HidePointerFocus(Control control) {
            // WinForms reveals focus on Tab but can keep that cue through a later mouse click.
            // Leave the Windows always-show-keyboard-cues setting in charge when enabled.
            if (SystemInformation.MenuAccessKeysUnderlined) return;
            Form form = control.FindForm();
            if (form != null && form.IsHandleCreated)
                SendMessage(form.Handle, ChangeUiStateMessage, new IntPtr(HideFocusCue), IntPtr.Zero);
        }
    }

    // WM_TIMER is clamped to 10ms and often ticks at 15.6ms. A one-shot high-resolution
    // waitable timer posts at most one pending frame to the UI, only during an animation.
    internal sealed class AnimationClock : IDisposable {
        [StructLayout(LayoutKind.Explicit, Size=220, CharSet=CharSet.Unicode)]
        private struct DisplayMode {
            [FieldOffset(68)] public ushort Size;
            [FieldOffset(184)] public uint Frequency;
        }
        [DllImport("user32.dll", CharSet=CharSet.Unicode)]
        private static extern bool EnumDisplaySettings(string device, int index, ref DisplayMode mode);
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
        private static extern Microsoft.Win32.SafeHandles.SafeWaitHandle CreateWaitableTimerEx(
            IntPtr attributes, string name, uint flags, uint access);
        [DllImport("kernel32.dll")]
        private static extern bool SetWaitableTimer(Microsoft.Win32.SafeHandles.SafeWaitHandle timer,
            ref long due, int period, IntPtr callback, IntPtr argument, bool resume);
        private sealed class Session {
            internal readonly System.Threading.ManualResetEvent Stop = new System.Threading.ManualResetEvent(false);
            internal volatile int Rate;
            internal int Pending;
        }
        private readonly Control owner;
        private Session session;
        private Form form;
        private string device;
        private long nextCheck;
        public event EventHandler Tick;
        internal AnimationClock(Control owner) { this.owner = owner; }
        internal static int RefreshRate(string name) {
            DisplayMode mode = new DisplayMode { Size = (ushort)Marshal.SizeOf(typeof(DisplayMode)) };
            return EnumDisplaySettings(name, -1, ref mode) && mode.Frequency >= 10 && mode.Frequency <= 1000
                ? (int)mode.Frequency : 60;
        }
        private void UpdateDisplay(object sender, EventArgs ignored) {
            if (session == null) return;
            string name = Screen.FromControl((Control)form ?? owner).DeviceName;
            long now = Stopwatch.GetTimestamp();
            if (device == name && now < nextCheck) return;
            device = name;
            session.Rate = RefreshRate(name);
            nextCheck = now + Stopwatch.Frequency;
        }
        public void Start() {
            if (session != null || !owner.IsHandleCreated || owner.IsDisposed) return;
            Session run = new Session();
            session = run;
            form = owner.FindForm();
            if (form != null) form.LocationChanged += UpdateDisplay;
            UpdateDisplay(this, EventArgs.Empty);
            var thread = new System.Threading.Thread(delegate() { Run(run); });
            thread.IsBackground = true;
            thread.Name = "CapriCore Setup animation";
            thread.Start();
        }
        private void Run(Session run) {
            try {
                using (var pulse = new System.Threading.AutoResetEvent(false)) {
                    var handle = CreateWaitableTimerEx(IntPtr.Zero, null, 2, 0x00100002);
                    bool precise = !handle.IsInvalid;
                    if (precise) { pulse.SafeWaitHandle.Close(); pulse.SafeWaitHandle = handle; }
                    else handle.Dispose();
                    var waits = new System.Threading.WaitHandle[] { run.Stop, pulse };
                    double next = Stopwatch.GetTimestamp();
                    while (true) {
                        double now = Stopwatch.GetTimestamp(), period = (double)Stopwatch.Frequency/run.Rate;
                        next += period;
                        if (next <= now) next = now + period;
                        long delay = Math.Max(1L,(long)Math.Round((next-now)*10000000.0/Stopwatch.Frequency));
                        long due = -delay;
                        if (precise && SetWaitableTimer(pulse.SafeWaitHandle, ref due, 0, IntPtr.Zero, IntPtr.Zero, false)) {
                            if (System.Threading.WaitHandle.WaitAny(waits)==0) return;
                        } else if (run.Stop.WaitOne((int)Math.Ceiling(delay/10000.0))) return;
                        if (System.Threading.Interlocked.Exchange(ref run.Pending,1)!=0) continue;
                        try {
                            owner.BeginInvoke((MethodInvoker)delegate {
                                try {
                                    if (session != run) return;
                                    if (Stopwatch.GetTimestamp() >= nextCheck) UpdateDisplay(this, EventArgs.Empty);
                                    if (Tick != null) Tick(this,EventArgs.Empty);
                                    // Skip deadlines while a costly frame paints, keeping the message
                                    // queue free for input, window moves and page transitions.
                                    if (session == run) owner.Update();
                                } finally { System.Threading.Interlocked.Exchange(ref run.Pending,0); }
                            });
                        } catch (InvalidOperationException) { return; }
                    }
                }
            } finally { run.Stop.Dispose(); }
        }
        public void Stop() {
            if (session == null) return;
            if (form != null) form.LocationChanged -= UpdateDisplay;
            form = null; device = null;
            Session old = session;
            session = null;
            try { old.Stop.Set(); } catch (ObjectDisposedException) { }
        }
        public void Dispose() { Stop(); }
    }

    public class Button : System.Windows.Forms.Button {
        public string PreviewRole { get; set; }
        public bool WrapText { get; set; }
        private bool hover, pressed;
        public Button() {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            FlatStyle = FlatStyle.Flat; FlatAppearance.BorderSize = 0;
            BackColor = Ink.Surface; ForeColor = Ink.Text;
        }
        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; pressed = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) {
            if (e.Button == MouseButtons.Left) {
                pressed = true;
                if (ShowFocusCues) Ink.HidePointerFocus(this);
            }
            Invalidate(); base.OnMouseDown(e);
        }
        protected override void OnMouseUp(MouseEventArgs e) { pressed = false; Invalidate(); base.OnMouseUp(e); }
        protected override void OnKeyDown(KeyEventArgs e) { if (e.KeyCode == Keys.Space) { pressed = true; Invalidate(); } base.OnKeyDown(e); }
        protected override void OnKeyUp(KeyEventArgs e) { pressed = false; Invalidate(); base.OnKeyUp(e); }
        protected override void OnEnabledChanged(EventArgs e) { pressed = false; Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { pressed = false; Invalidate(); base.OnLostFocus(e); }
        protected override void OnChangeUICues(UICuesEventArgs e) { Invalidate(); base.OnChangeUICues(e); }
        protected override void OnPaint(PaintEventArgs e) {
            Graphics g = e.Graphics; float s = Ink.Scale(g);
            g.Clear(Parent == null ? Ink.Canvas : Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            bool info = Name != null && Name.StartsWith("info-", StringComparison.Ordinal);
            bool keyboardFocus = Enabled && Focused && ShowFocusCues;
            Color accent = PreviewRole == "danger" ? Ink.Red : Ink.Cyan;
            if (info) {
                float size = Math.Max(2, Math.Min(Width, Height) - 8 * s);
                RectangleF ring = new RectangleF((Width - size) / 2f, (Height - size) / 2f, size, size);
                using (GraphicsPath outline = Ink.Cut(ring, 4 * s))
                using (Brush brush = new SolidBrush(hover || keyboardFocus ? Ink.Raised : BackColor))
                using (Pen pen = new Pen(Enabled ? (hover || keyboardFocus ? Ink.Cyan : Ink.Muted) : Ink.Disabled, keyboardFocus ? 2 * s : s)) {
                    g.FillPath(brush, outline); g.DrawPath(pen, outline);
                }
                TextRenderer.DrawText(g, "i", Font, Rectangle.Round(ring), Enabled ? (keyboardFocus ? Ink.Cyan : Ink.Muted) : Ink.Disabled,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
                return;
            }
            bool pending = PreviewRole == "pending";
            bool primary = PreviewRole == "primary" || pending;
            if (Ink.Setup && primary) accent = Ink.Green;
            if (PreviewRole == "link") {
                if (keyboardFocus) ControlPaint.DrawFocusRectangle(g, ClientRectangle, Ink.Cyan, Ink.Canvas);
                TextRenderer.DrawText(g,Text,Font,ClientRectangle,Enabled ? (hover || keyboardFocus ? Ink.Cyan : Ink.Text) : Ink.Disabled, Ink.Flags(this,false,ShowKeyboardCues) | TextFormatFlags.HorizontalCenter | TextFormatFlags.EndEllipsis);
                return;
            }
            Color fill = primary ? (Enabled && !pending ? (pressed ? Color.FromArgb(75, 199, 198) : accent) : Ink.Raised) : (hover && Enabled ? Ink.Raised : Ink.Surface);
            RectangleF bounds = new RectangleF(s / 2f, s / 2f, Math.Max(1, Width - s), Math.Max(1, Height - s));
            using (GraphicsPath path = Ink.Cut(bounds, 7 * s))
            using (Brush brush = new SolidBrush(fill))
            using (Pen pen = new Pen(Enabled && !pending ? (hover || keyboardFocus || primary ? accent : Ink.Line) : Ink.Line, s)) {
                g.FillPath(brush, path); g.DrawPath(pen, path);
            }
            if (keyboardFocus) {
                RectangleF focus = bounds; focus.Inflate(-3 * s, -3 * s);
                using (GraphicsPath path = Ink.Cut(focus, 5 * s))
                using (Pen pen = new Pen(primary && !pending ? Ink.Canvas : accent, 1.5f * s)) g.DrawPath(pen, path);
            }
            Rectangle text = ClientRectangle; text.Inflate(-(int)(9 * s), -(int)(2 * s));
            TextFormatFlags flags = Ink.Flags(this, WrapText, ShowKeyboardCues) | TextFormatFlags.HorizontalCenter;
            Color textColor = pending ? Ink.Muted : Enabled ? (primary ? Ink.Canvas : Ink.Text) : Ink.Disabled;
            if (primary) {
                using (Font emphasis = new Font("Segoe UI Semibold", Font.Size, Font.Style, Font.Unit)) {
                    bool rtl = RightToLeft == RightToLeft.Yes;
                    if (!WrapText && TextRenderer.MeasureText(g, Text, emphasis, text.Size, flags).Width + 21 * s <= text.Width) {
                        int inset = (int)(15 * s);
                        if (rtl) text.X += inset;
                        text.Width -= inset;
                        float tip = rtl ? 12 * s : Width - 12 * s, direction = rtl ? -1 : 1, mid = Height / 2f;
                        using (Pen arrow = new Pen(textColor, 1.5f * s)) {
                            g.DrawLine(arrow, tip - direction * 8 * s, mid, tip, mid);
                            g.DrawLines(arrow, new PointF[] { new PointF(tip - direction * 4 * s, mid - 4 * s), new PointF(tip, mid), new PointF(tip - direction * 4 * s, mid + 4 * s) });
                        }
                    }
                    Font selected = TextRenderer.MeasureText(g, Text, emphasis, text.Size, flags).Width <= text.Width ? emphasis : Font;
                    TextRenderer.DrawText(g, Text, selected, text, textColor, flags);
                }
            } else TextRenderer.DrawText(g, Text, Font, text, textColor, flags);
        }
    }

    internal static class ChoicePaint {
        internal static void Draw(Control control, PaintEventArgs e, bool check, CheckState state, bool hover, bool keyboardFocus, bool keyboardCues,
            float padding = 0, float offset = 0, double warning = 0) {
            Graphics g = e.Graphics; float s = Ink.Scale(g);
            g.Clear(control.Parent == null ? Ink.Canvas : control.Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float size = Math.Max(13 * s, Math.Min(17 * s, control.Font.Height));
            bool rtl = control.RightToLeft == RightToLeft.Yes;
            bool selected = state != CheckState.Unchecked;
            RadioButton answer = control as RadioButton;
            bool card = answer != null && answer.SurveyAnswer;
            float edgeInset = (card ? 11 : 2) * s + padding + (rtl ? -offset : offset);
            if (warning > 0) {
                var outline = new RectangleF(s, s, Math.Max(1,control.Width-2*s), Math.Max(1,control.Height-2*s));
                using (var path = Ink.Cut(outline, 7*s))
                using (var tint = new SolidBrush(Color.FromArgb((int)(38*warning), Ink.Red)))
                using (var stroke = new Pen(Color.FromArgb((int)(230*warning), Ink.Red), 1.35f*s)) {
                    g.FillPath(tint,path);
                    g.DrawPath(stroke,path);
                }
            }
            RectangleF box = new RectangleF(rtl ? control.Width - size - edgeInset : edgeInset, (control.Height - size) / 2f, size, size);
            if (card) {
                RectangleF bounds = new RectangleF(s / 2f, s / 2f, Math.Max(1, control.Width - s), Math.Max(1, control.Height - s));
                Color border = control.Enabled && (selected || hover || keyboardFocus) ? Ink.Cyan : Ink.Line;
                using (GraphicsPath outline = Ink.Cut(bounds, 7 * s))
                using (Brush fill = new SolidBrush(control.Enabled && (selected || hover) ? Ink.Raised : Ink.Surface))
                using (Pen stroke = new Pen(border, keyboardFocus ? 2 * s : s) { Alignment = PenAlignment.Inset }) {
                    g.FillPath(fill, outline);
                    g.DrawPath(stroke, outline);
                }
            }
            Color edge = control.Enabled ? (selected && Ink.Setup ? Ink.Green : selected || hover || keyboardFocus ? Ink.Cyan : Ink.Muted) : Ink.Disabled;
            if (warning > 0) {
                edge = SystemInformation.HighContrast ? SystemColors.Highlight : Ink.Red;
                for (int i=3;i>0;i--) {
                    var glow = box;
                    glow.Inflate(i*s,i*s);
                    using (var pen = new Pen(Color.FromArgb((int)((4-i)*28*warning),edge),2*s))
                        g.DrawRectangle(pen,glow.X,glow.Y,glow.Width,glow.Height);
                }
            }
            using (Brush brush = new SolidBrush(selected && control.Enabled ? (Ink.Setup ? Ink.Green : Ink.Cyan) : Ink.Surface))
            using (Pen pen = new Pen(edge, keyboardFocus && !card ? 2 * s : s)) {
                if (check) { g.FillRectangle(brush, box); g.DrawRectangle(pen, box.X, box.Y, box.Width, box.Height); }
                else { g.FillEllipse(brush, box); g.DrawEllipse(pen, box); }
            }
            if (selected) {
                Color mark = control.Enabled ? Ink.Canvas : Ink.Disabled;
                if (!check) {
                    RectangleF dot = box; dot.Inflate(-5 * s, -5 * s);
                    using (Brush brush = new SolidBrush(mark)) g.FillEllipse(brush, dot);
                } else using (Pen pen = new Pen(mark, 1.8f * s)) {
                    if (state == CheckState.Indeterminate) g.DrawLine(pen, box.X + 4 * s, box.Y + box.Height / 2, box.Right - 4 * s, box.Y + box.Height / 2);
                    else g.DrawLines(pen, new PointF[] { new PointF(box.X + 3 * s, box.Y + size * .5f), new PointF(box.X + size * .43f, box.Bottom - 3 * s), new PointF(box.Right - 3 * s, box.Y + 3 * s) });
                }
            }
            int inset = (int)Math.Ceiling(size + edgeInset + 10 * s);
            int opposite = card ? (int)Math.Ceiling(9 * s) : (int)Math.Ceiling(padding + (rtl ? offset : -offset));
            Rectangle text = new Rectangle(rtl ? opposite : inset, 0, Math.Max(0, control.Width - inset - opposite), control.Height);
            Color textColor = control.Enabled ? (keyboardFocus ? Ink.Cyan : Ink.Text) : Ink.Disabled;
            TextRenderer.DrawText(g, control.Text, control.Font, text, textColor, Ink.Flags(control, true, keyboardCues));
        }
    }
    public class CheckBox : System.Windows.Forms.CheckBox {
        private bool hover;
        public CheckBox() { SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true); BackColor = Ink.Canvas; ForeColor = Ink.Text; }
        protected override void OnPaint(PaintEventArgs e) { ChoicePaint.Draw(this, e, true, CheckState, hover, Enabled && Focused && ShowFocusCues, ShowKeyboardCues); }
        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) {
            if (e.Button == MouseButtons.Left && ShowFocusCues) Ink.HidePointerFocus(this);
            base.OnMouseDown(e);
        }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnChangeUICues(UICuesEventArgs e) { Invalidate(); base.OnChangeUICues(e); }
        protected override void OnCheckStateChanged(EventArgs e) { Invalidate(); base.OnCheckStateChanged(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
    }
    public class RadioButton : System.Windows.Forms.RadioButton {
        public bool SurveyAnswer { get; set; }
        private bool hover;
        public RadioButton() { SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true); BackColor = Ink.Canvas; ForeColor = Ink.Text; }
        protected override void OnPaint(PaintEventArgs e) { ChoicePaint.Draw(this, e, false, Checked ? CheckState.Checked : CheckState.Unchecked, hover, Enabled && Focused && ShowFocusCues, ShowKeyboardCues); }
        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) {
            if (e.Button == MouseButtons.Left && ShowFocusCues) Ink.HidePointerFocus(this);
            base.OnMouseDown(e);
        }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnChangeUICues(UICuesEventArgs e) { Invalidate(); base.OnChangeUICues(e); }
        protected override void OnCheckedChanged(EventArgs e) { Invalidate(); base.OnCheckedChanged(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
    }

    // Native, single-surface picker. The same stills serve every frame and source files
    // are closed when the page is left. Selection is committed before the slide ends.
    public sealed class CharacterCarousel : Control {
        private readonly List<string> names = new List<string>();
        private readonly List<Image> portraits = new List<Image>();
        private sealed class Arrow : System.Windows.Forms.Button {
            private readonly int direction;
            public Arrow(int direction) {
                this.direction = direction;
                SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                    ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
                Cursor = Cursors.Hand;
                FlatStyle = FlatStyle.Flat; FlatAppearance.BorderSize = 0;
                AccessibleRole = AccessibleRole.PushButton;
            }
            protected override void OnPaint(PaintEventArgs e) {
                Graphics g = e.Graphics;
                float s = Ink.LayoutScale;
                g.Clear(Parent.BackColor);
                g.SmoothingMode = SmoothingMode.AntiAlias;
                bool over = ClientRectangle.Contains(PointToClient(MousePosition));
                bool focus = Focused && ShowFocusCues;
                Color edge = SystemInformation.HighContrast ? SystemColors.WindowText :
                    focus || over ? Ink.Yellow : Ink.Cyan;
                RectangleF box = new RectangleF(s, s, Width - 2*s, Height - 2*s);
                using (GraphicsPath path = Ink.Cut(box, 8*s))
                using (Brush fill = new SolidBrush(SystemInformation.HighContrast ? SystemColors.Window :
                    over ? Ink.Raised : Ink.Surface))
                using (Pen outline = new Pen(edge, focus ? 2*s : s))
                using (Pen mark = new Pen(edge, Math.Max(2, 2.5f*s))) {
                    g.FillPath(fill, path); g.DrawPath(outline, path);
                    float x = Width*.5f, y = Height*.5f, r = Math.Min(Width, Height)*.17f;
                    g.DrawLines(mark, new[] { new PointF(x - direction*r*.55f,y-r),
                        new PointF(x + direction*r*.55f,y), new PointF(x - direction*r*.55f,y+r) });
                }
            }
            protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); Invalidate(); }
            protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); Invalidate(); }
        }
        private readonly Arrow previous = new Arrow(-1), next = new Arrow(1);
        private readonly AnimationClock frames;
        private readonly Stopwatch animation = new Stopwatch();
        private double position, start, destination;
        private int selected;
        private bool initialized;
        public event EventHandler SelectedIndexChanged;

        public CharacterCarousel() {
            frames = new AnimationClock(this);
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            AccessibleRole = AccessibleRole.Grouping;
            BackColor = Ink.Canvas;
            previous.Click += delegate { MoveSelection(-1); };
            next.Click += delegate { MoveSelection(1); };
            Controls.Add(previous);
            Controls.Add(next);
            frames.Tick += delegate { Advance(); Invalidate(); };
        }

        public void Initialize(string[] labels, string[] paths, int initial) {
            if (initialized || labels.Length < 1 || labels.Length != paths.Length)
                throw new ArgumentException("Invalid character choices.");
            for (int i = 0; i < labels.Length; i++) {
                names.Add(labels[i]);
                portraits.Add(String.IsNullOrEmpty(paths[i]) ? null : Image.FromFile(paths[i]));
            }
            selected = Math.Max(0, Math.Min(initial, names.Count - 1));
            position = destination = selected;
            initialized = true;
            previous.Visible = next.Visible = previous.Enabled = next.Enabled = names.Count > 1;
            LayoutArrows();
            Describe();
        }

        public int SelectedIndex {
            get { return selected; }
            set {
                if (value < 0 || value >= names.Count) throw new ArgumentOutOfRangeException("value");
                int step = value - selected;
                if (Math.Abs(step) > names.Count / 2) step -= Math.Sign(step) * names.Count;
                MoveSelection(step);
            }
        }
        public void MoveSelection(int step) {
            if (!initialized || step == 0 || names.Count == 1) return;
            Advance();
            selected = Wrap(selected + step);
            start = position;
            destination = names.Count == 2 ? selected : destination + step;
            if (Visible && IsHandleCreated && ProgressBar.MotionAllowed()) {
                animation.Restart();
                frames.Start();
            } else { position = destination; frames.Stop(); animation.Reset(); }
            Describe();
            if (SelectedIndexChanged != null) SelectedIndexChanged(this, EventArgs.Empty);
            Invalidate();
        }
        private int Wrap(int index) { return (index % names.Count + names.Count) % names.Count; }
        private void Describe() {
            AccessibleDescription = names[selected];
            previous.AccessibleName = names[Wrap(selected - 1)];
            next.AccessibleName = names[Wrap(selected + 1)];
            if (IsHandleCreated) AccessibilityNotifyClients(AccessibleEvents.NameChange, -1);
        }
        private void Advance() {
            if (!animation.IsRunning) return;
            double remaining = Math.Max(0, 1 - animation.Elapsed.TotalMilliseconds / 320.0);
            position = destination + (start - destination) * remaining * remaining * remaining;
            if (remaining == 0) { animation.Reset(); frames.Stop(); }
        }
        private void LayoutArrows() {
            if (previous == null || next == null) return;
            int size = Math.Min(Math.Max(22, Width/11), (int)(42*Ink.LayoutScale));
            int inset = Math.Max(4, (int)(9*Ink.LayoutScale)), y = (int)(Height*.47f - size/2);
            previous.SetBounds(inset, y, size, size);
            next.SetBounds(Math.Max(0, Width - inset - size), y, size, size);
        }
        protected override void OnResize(EventArgs e) { base.OnResize(e); LayoutArrows(); }
        protected override bool ProcessCmdKey(ref Message msg, Keys keyData) {
            if (keyData == Keys.Left || keyData == Keys.Right) {
                MoveSelection(keyData == Keys.Left ? -1 : 1); return true;
            }
            if (initialized && (keyData == Keys.Home || keyData == Keys.End)) {
                SelectedIndex = keyData == Keys.Home ? 0 : names.Count - 1; return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }
        private float Spacing { get { return Width * .32f; } }
        private float FloorY { get { return Math.Max(1, Height - Font.Height*2.8f - 12*Ink.LayoutScale); } }
        protected override void OnMouseClick(MouseEventArgs e) {
            base.OnMouseClick(e);
            if (e.Button != MouseButtons.Left || !initialized || Spacing <= 0) return;
            int slot = (int)Math.Round((e.X - Width * .5) / Spacing + position);
            if (names.Count <= 2 && (slot < 0 || slot >= names.Count)) return;
            if (Math.Abs(slot - position) <= 1.3) SelectedIndex = Wrap(slot);
        }
        protected override void OnPaint(PaintEventArgs e) {
            base.OnPaint(e);
            if (!initialized || Width < 12 || Height < Font.Height*4) return;
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            DrawStage(g);
            int center = (int)Math.Round(position);
            for (int offset = -1; offset <= 1; offset++) {
                if (offset == 0) continue;
                if (names.Count <= 2 && (center + offset < 0 || center + offset >= names.Count)) continue;
                DrawChoice(g, center + offset);
            }
            DrawChoice(g, center);
        }
        private void DrawStage(Graphics g) {
            float s = Ink.LayoutScale, w = Width, h = Height, center = w/2, floor = FloorY;
            if (SystemInformation.HighContrast) { g.Clear(SystemColors.Window); return; }
            using (LinearGradientBrush backdrop = new LinearGradientBrush(ClientRectangle, Ink.Surface, Ink.Canvas, 90f)) {
                g.FillRectangle(backdrop, ClientRectangle);
            }
            // A soft light behind the full silhouette and a shallow faceted plinth.
            using (GraphicsPath light = new GraphicsPath()) {
                light.AddEllipse(center-w*.37f, -floor*.17f, w*.74f, floor*1.34f);
                using (PathGradientBrush glow = new PathGradientBrush(light)) {
                    glow.CenterColor = Color.FromArgb(43, Ink.Cyan);
                    glow.SurroundColors = new[] {Color.FromArgb(0, Ink.Cyan)};
                    g.FillPath(glow, light);
                }
            }
            float rx = w*.235f, ry = Math.Min(15*s, h*.043f);
            PointF[] top = { new PointF(center-rx,floor), new PointF(center-rx*.65f,floor-ry),
                new PointF(center+rx*.65f,floor-ry), new PointF(center+rx,floor),
                new PointF(center+rx*.65f,floor+ry), new PointF(center-rx*.65f,floor+ry) };
            using (Brush face = new SolidBrush(Ink.Raised))
            using (Brush front = new SolidBrush(Ink.Surface))
            using (Pen rim = new Pen(Color.FromArgb(110, Ink.Cyan), Math.Max(1, s)))
            using (Pen rail = new Pen(Ink.Line, s))
            using (Pen accent = new Pen(Ink.Yellow, Math.Max(1, 2*s)))
            using (Pen corner = new Pen(Ink.Red, Math.Max(1, 2*s))) {
                // Only a few perspective seams; they stay below the portraits.
                g.DrawLine(rail, 0, floor, w, floor);
                foreach (float x in new[] {.08f, .25f, .75f, .92f})
                    g.DrawLine(rail, center+(w*x-center)*.54f, floor-ry, w*x, floor+ry*2);
                float depth = Math.Min(7*s, h*.025f);
                PointF[] band = { top[0],top[5],top[4],top[3],new PointF(top[3].X,top[3].Y+depth),
                    new PointF(top[4].X,top[4].Y+depth),new PointF(top[5].X,top[5].Y+depth),
                    new PointF(top[0].X,top[0].Y+depth) };
                g.FillPolygon(front, band); g.FillPolygon(face, top); g.DrawPolygon(rim, top);
                g.DrawLine(accent, center-10*s, floor+ry+depth, center+10*s, floor+ry+depth);
                g.DrawLines(rail, new[] {new PointF(0,h-1),new PointF(w-12*s,h-1),new PointF(w-1,h-12*s)});
                g.DrawLines(rail, new[] {new PointF(0,15*s),new PointF(15*s,1),new PointF(w-1,1)});
                g.DrawLine(corner, 1, 15*s, 10*s, 6*s);
                g.DrawLine(rail, w-14*s,h-1,w-1,h-14*s);
            }
        }
        private void DrawChoice(Graphics g, int slot) {
            int index = Wrap(slot);
            float d = (float)(slot - position), distance = Math.Abs(d);
            float focus = Math.Max(0, 1 - distance);
            float intensity = Math.Min(1, Math.Max(0, (1.5f - distance) * 2));
            if (intensity == 0) return;
            float center = Width * .5f + d * Spacing;
            float baseline = FloorY - (1-focus)*Height*.105f;
            float height = (FloorY - 12*Ink.LayoutScale) * (.61f + .39f * focus);
            if (height <= 0) return;
            Image image = portraits[index];
            if (image != null) {
                float width = height * image.Width / image.Height;
                float limit = Width * (.18f + .24f * focus);
                if (width > limit) { height *= limit / width; width = limit; }
                Rectangle target = Rectangle.Round(new RectangleF(center - width / 2, baseline - height, width, height));
                float grey = 1 - focus;
                ColorMatrix colors = new ColorMatrix();
                // Transform into neutral luminance as each neighbour recedes.
                colors.Matrix00 = focus + grey * .30f; colors.Matrix01 = colors.Matrix02 = grey * .30f;
                colors.Matrix11 = focus + grey * .59f; colors.Matrix10 = colors.Matrix12 = grey * .59f;
                colors.Matrix22 = focus + grey * .11f; colors.Matrix20 = colors.Matrix21 = grey * .11f;
                colors.Matrix33 = (.36f + .64f * focus) * intensity;
                using (ImageAttributes attrs = new ImageAttributes()) {
                    attrs.SetColorMatrix(colors);
                    attrs.SetWrapMode(WrapMode.TileFlipXY);
                    g.DrawImage(image, target, 0, 0, image.Width, image.Height, GraphicsUnit.Pixel, attrs);
                }
            }
            float labelWidth = Width * (.23f + .17f*focus);
            float labelTop = FloorY + Math.Min(26*Ink.LayoutScale, Height*.078f);
            Rectangle label = Rectangle.Round(new RectangleF(center - labelWidth/2, labelTop,
                labelWidth, Math.Max(Font.Height, Height-labelTop-4*Ink.LayoutScale)));
            Color color = SystemInformation.HighContrast ? SystemColors.WindowText : Color.FromArgb(
                (int)(Ink.Muted.R + focus*(Ink.Text.R-Ink.Muted.R)),
                (int)(Ink.Muted.G + focus*(Ink.Text.G-Ink.Muted.G)),
                (int)(Ink.Muted.B + focus*(Ink.Text.B-Ink.Muted.B)));
            TextRenderer.DrawText(g, names[index], Font, label, color,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.WordBreak |
                TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.PreserveGraphicsClipping);
        }
        protected override void Dispose(bool disposing) {
            if (disposing) {
                frames.Dispose();
                foreach (Image image in portraits) if (image != null) image.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    public class ComboBox : System.Windows.Forms.ComboBox {
        private const int MouseWheelMessage = 0x020A;
        private const int ScanDuration = 200;
        private const uint RedrawImmediately = 0x0121; // RDW_INVALIDATE | RDW_NOERASE | RDW_UPDATENOW

        [StructLayout(LayoutKind.Sequential)]
        private struct WindowRect { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)]
        private struct ComboInfo {
            public int Size;
            public WindowRect Item, Button;
            public uint ButtonState;
            public IntPtr Combo, Edit, List;
        }
        [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")] private static extern bool GetComboBoxInfo(IntPtr window, ref ComboInfo info);
        [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr window, out WindowRect rect);
        [DllImport("user32.dll")] private static extern bool RedrawWindow(IntPtr window, IntPtr rect, IntPtr region, uint flags);

        private sealed class DropDownPlacement : NativeWindow {
            private const int WindowPositionChanging = 0x0046;
            private const uint NoMove = 0x0002, NoActivate = 0x0010, ShowWindow = 0x0040, HideWindow = 0x0080;
            [StructLayout(LayoutKind.Sequential)]
            private struct WindowPosition {
                public IntPtr Window, InsertAfter;
                public int X, Y, Width, Height;
                public uint Flags;
            }
            [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);

            internal bool Positioned { get; private set; }
            internal void Prepare(IntPtr window) { Positioned = false; AssignHandle(window); }

            protected override void WndProc(ref Message message) {
                bool placed = false;
                if (message.Msg == WindowPositionChanging && !IsWindowVisible(Handle)) {
                    var position = (WindowPosition)Marshal.PtrToStructure(message.LParam, typeof(WindowPosition));
                    placed = (position.Flags & (NoMove | NoActivate | ShowWindow | HideWindow)) == NoActivate;
                    if (placed) {
                        // Show at the coordinates Windows chose, before its slide takes a
                        // static snapshot and blocks the UI thread. Keep the owner focused.
                        position.Flags |= ShowWindow;
                        Marshal.StructureToPtr(position, message.LParam, false);
                        Positioned = true;
                    }
                }
                base.WndProc(ref message);
                if (placed && Handle != IntPtr.Zero) ReleaseHandle();
            }
        }

        private readonly Stopwatch scanClock = new Stopwatch();
        private AnimationClock scanFrames;
        private DropDownPlacement placement;
        private IntPtr popup;
        private int popupHeight;
        private double scanTime;

        public ComboBox() {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.UserPaint, DropDownStyle == ComboBoxStyle.DropDownList);
            DrawMode = DrawMode.OwnerDrawFixed; FlatStyle = FlatStyle.Flat;
            BackColor = Ink.Surface; ForeColor = Ink.Text;
            FontChanged += delegate { UpdateItemHeight(); };
        }
        private void UpdateItemHeight() { ItemHeight = Math.Max(18, Font.Height + 5); }
        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); UpdateItemHeight(); }
        protected override void OnHandleDestroyed(EventArgs e) { StopDropDownScan(); base.OnHandleDestroyed(e); }
        protected override void OnDropDownStyleChanged(EventArgs e) { SetStyle(ControlStyles.UserPaint, DropDownStyle == ComboBoxStyle.DropDownList); Invalidate(); base.OnDropDownStyleChanged(e); }
        protected override void OnSelectedIndexChanged(EventArgs e) { Invalidate(); base.OnSelectedIndexChanged(e); }
        protected override void OnTextChanged(EventArgs e) { Invalidate(); base.OnTextChanged(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnMouseDown(MouseEventArgs e) {
            if (e.Button == MouseButtons.Left && ShowFocusCues) Ink.HidePointerFocus(this);
            base.OnMouseDown(e);
        }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnChangeUICues(UICuesEventArgs e) { Invalidate(); base.OnChangeUICues(e); }
        protected override void OnDropDown(EventArgs e) {
            StopDropDownScan();
            var info = new ComboInfo { Size = Marshal.SizeOf(typeof(ComboInfo)) };
            if (DropDownStyle == ComboBoxStyle.DropDownList && Items.Count > 0 && ProgressBar.MotionAllowed() &&
                GetComboBoxInfo(Handle, ref info) && info.List != IntPtr.Zero) {
                // Animate the owner-drawn rows inside the native list. Its input, scroll bar,
                // placement at screen edges and accessibility tree are available immediately.
                popup = info.List;
                if (placement == null) placement = new DropDownPlacement();
                placement.Prepare(popup);
                scanTime = 0;
                scanClock.Restart();
                if (scanFrames == null) {
                    scanFrames = new AnimationClock(this);
                    scanFrames.Tick += AdvanceDropDownScan;
                }
                scanFrames.Start();
            }
            Invalidate();
            base.OnDropDown(e);
        }
        protected override void OnDropDownClosed(EventArgs e) {
            StopDropDownScan();
            Invalidate();
            base.OnDropDownClosed(e);
        }
        protected override void Dispose(bool disposing) {
            if (disposing) StopDropDownScan();
            base.Dispose(disposing);
        }
        private void StopDropDownScan() {
            scanClock.Reset();
            if (scanFrames != null) scanFrames.Stop();
            if (placement != null && placement.Handle != IntPtr.Zero) placement.ReleaseHandle();
            popup = IntPtr.Zero;
            popupHeight = 0;
        }
        private void AdvanceDropDownScan(object sender, EventArgs e) {
            WindowRect rect;
            if (!DroppedDown || !placement.Positioned || !GetClientRect(popup, out rect)) { StopDropDownScan(); return; }
            popupHeight = rect.Bottom - rect.Top;
            scanTime = scanClock.Elapsed.TotalMilliseconds;
            IntPtr list = popup;
            if (scanTime >= ScanDuration) StopDropDownScan();
            RedrawWindow(list, IntPtr.Zero, IntPtr.Zero, RedrawImmediately);
        }
        private static double EaseScan(double progress) {
            double remaining = 1 - Math.Max(0, Math.Min(1, progress));
            return 1 - remaining * remaining * remaining;
        }
        private static Color FadeRowText(Color text, Color fill, double amount) {
            return Color.FromArgb(
                (int)Math.Round(fill.R + (text.R - fill.R) * amount),
                (int)Math.Round(fill.G + (text.G - fill.G) * amount),
                (int)Math.Round(fill.B + (text.B - fill.B) * amount));
        }
        private void PaintScanEdge(Graphics graphics, Rectangle row, int height, bool rtl) {
            float tip = (float)(height * EaseScan(scanTime / 157));
            if (tip < 1) return;
            float tail = Math.Max(0, tip - Math.Max(2 * row.Height, height * .28f));
            float opacity = (float)(Math.Min(1, scanTime / 36) * Math.Min(1, (ScanDuration - scanTime) / 55));
            int width = Math.Max(1, (int)Math.Round(2 * Ink.Scale(graphics)));
            float x = rtl ? row.Right - width : row.Left;
            RectangleF beam = new RectangleF(x, tail, width, tip - tail);
            RectangleF visible = RectangleF.Intersect(beam, row);
            if (visible.IsEmpty) return;
            using (var brush = new LinearGradientBrush(beam, Color.FromArgb(0, Ink.Cyan),
                Color.FromArgb((int)(220 * opacity), Ink.Cyan), LinearGradientMode.Vertical)) {
                graphics.FillRectangle(brush, visible);
            }
        }
        protected override void OnPaint(PaintEventArgs e) { if (DropDownStyle == ComboBoxStyle.DropDownList) PaintSelection(e.Graphics); base.OnPaint(e); }
        protected override void WndProc(ref Message message) {
            if (message.Msg == MouseWheelMessage && DropDownStyle == ComboBoxStyle.DropDownList) {
                // Native WinForms combos change selection on a wheel message even
                // while closed. Scroll the page if the message reaches the picker.
                for (Control ancestor = Parent; ancestor != null; ancestor = ancestor.Parent) {
                    Panel panel = ancestor as Panel;
                    if (panel == null || !panel.AutoScroll || !panel.IsHandleCreated) continue;
                    SendMessage(panel.Handle, message.Msg, message.WParam, message.LParam);
                    break;
                }
                message.Result = IntPtr.Zero;
                return;
            }
            // Render the same live selection for native accessibility/print
            // captures. Native dropdown and keyboard messages remain untouched.
            if (message.Msg == 0x0318 && message.WParam != IntPtr.Zero && DropDownStyle == ComboBoxStyle.DropDownList) {
                using (Graphics graphics = Graphics.FromHdc(message.WParam)) PaintSelection(graphics);
                return;
            }
            base.WndProc(ref message);
        }
        internal void PaintSelection(Graphics g) {
            float s = Ink.Scale(g);
            g.Clear(Ink.Surface);
            bool rtl = RightToLeft == RightToLeft.Yes;
            float width = Math.Max(24 * s, Height);
            RectangleF arrow = new RectangleF(rtl ? 0 : Width - width, 0, width, Height);
            bool keyboardFocus = Enabled && Focused && ShowFocusCues;
            using (Brush fill = new SolidBrush(Enabled && (keyboardFocus || DroppedDown) ? Ink.Raised : Ink.Surface)) g.FillRectangle(fill, arrow);
            float stroke = keyboardFocus ? 2 * s : s;
            using (Pen border = new Pen(Enabled && (keyboardFocus || DroppedDown) ? Ink.Cyan : Ink.Line, stroke)) g.DrawRectangle(border, stroke / 2, stroke / 2, Math.Max(1, Width - stroke), Math.Max(1, Height - stroke));
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float x = arrow.X + arrow.Width / 2, y = Height / 2f;
            using (Pen pen = new Pen(Enabled ? Ink.Cyan : Ink.Disabled, 1.5f * s)) g.DrawLines(pen, new PointF[] { new PointF(x - 4 * s, y - 2 * s), new PointF(x, y + 2 * s), new PointF(x + 4 * s, y - 2 * s) });
            Rectangle text = new Rectangle((int)(rtl ? width + 8 * s : 8 * s), 0, Math.Max(0, Width - (int)(width + 16 * s)), Height);
            string selected = SelectedIndex >= 0 && SelectedIndex < Items.Count ? GetItemText(SelectedItem) : Text;
            TextRenderer.DrawText(g, selected, Font, text, Enabled ? Ink.Text : Ink.Disabled, Ink.Flags(this, false, ShowKeyboardCues));
        }
        protected override void OnDrawItem(DrawItemEventArgs e) {
            bool selected = (e.State & DrawItemState.Selected) != 0;
            Color fill = selected ? Ink.Raised : Ink.Surface;
            using (Brush brush = new SolidBrush(fill)) e.Graphics.FillRectangle(brush, e.Bounds);
            string text = e.Index >= 0 && e.Index < Items.Count ? GetItemText(Items[e.Index]) : Text;
            Rectangle bounds = e.Bounds; int inset = Math.Max(4, (int)(6 * Ink.Scale(e.Graphics)));
            bounds.Inflate(-inset, 0);
            Color foreground = Enabled ? (selected ? Ink.Cyan : Ink.Text) : Ink.Disabled;
            bool rtl = RightToLeft == RightToLeft.Yes;
            if (scanClock.IsRunning && placement.Positioned && e.Index >= 0 && (e.State & DrawItemState.ComboBoxEdit) == 0) {
                int height = Math.Max(popupHeight, e.Bounds.Bottom);
                double row = Math.Max(0, e.Bounds.Top) / (double)Math.Max(1, height - e.Bounds.Height);
                double reveal = EaseScan((scanTime - 6 - 50 * row) / 136);
                int offset = (int)Math.Round((1 - reveal) * inset);
                bounds.Offset(rtl ? offset : -offset, 0);
                foreground = FadeRowText(foreground, fill, reveal);
                PaintScanEdge(e.Graphics, e.Bounds, height, rtl);
            }
            TextRenderer.DrawText(e.Graphics, text, Font, bounds, foreground, Ink.Flags(this, false, ShowKeyboardCues));
            if (Enabled && ShowFocusCues && (e.State & (DrawItemState.Focus | DrawItemState.ComboBoxEdit)) == DrawItemState.Focus) {
                int edge = Math.Max(2, (int)(2 * Ink.Scale(e.Graphics)));
                int x = rtl ? e.Bounds.Right - edge : e.Bounds.Left;
                using (Brush brush = new SolidBrush(Ink.Cyan)) e.Graphics.FillRectangle(brush, x, e.Bounds.Top, edge, e.Bounds.Height);
            }
            base.OnDrawItem(e);
        }
    }

    public class ProgressBar : System.Windows.Forms.ProgressBar {
        private const int SweepDuration = 1700;
        private const int BreathDuration = 4800;
        private const float BreathStretch = .025f;
        private const uint SpiGetClientAreaAnimation = 0x1042;
        private static readonly Color FillStart = Color.FromArgb(38, 143, 159);
        private static readonly Color FillEnd = Color.FromArgb(88, 222, 222);
        private readonly Stopwatch sweepClock = new Stopwatch();
        private Bitmap marker;
        private AnimationClock sweepTimer;
        private Form ownerForm;
        private bool animateProgress;
        private bool motionAllowed;
        private long checkMotionAfter;

        [DllImport("user32.dll")]
        private static extern bool SystemParametersInfo(uint action, uint parameter, out int value, uint flags);

        internal static bool MotionAllowed() {
            int animations;
            return !SystemInformation.HighContrast &&
                SystemParametersInfo(SpiGetClientAreaAnimation, 0, out animations, 0) && animations != 0;
        }

        public bool AnimateProgress {
            get { return animateProgress; }
            set {
                animateProgress = value;
                UpdateSweep();
            }
        }

        public ProgressBar() { SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true); BackColor = Ink.Surface; ForeColor = Ink.Cyan; }
        public bool HasMarker { get { return marker != null; } }
        public void SetMarker(string file, Rectangle source) {
            using (Bitmap image = new Bitmap(file)) {
                if (source.IsEmpty) source = new Rectangle(Point.Empty, image.Size);
                Bitmap cropped = image.Clone(source, System.Drawing.Imaging.PixelFormat.Format32bppArgb);
                if (marker != null) marker.Dispose();
                marker = cropped;
            }
            UpdateSweep();
            Invalidate();
        }
        protected override void Dispose(bool disposing) {
            if (disposing) {
                animateProgress = false;
                sweepClock.Reset();
                if (ownerForm != null) ownerForm.Resize -= OwnerResized;
                ownerForm = null;
                if (sweepTimer != null) {
                    sweepTimer.Dispose();
                    sweepTimer = null;
                }
                if (marker != null) {
                    marker.Dispose();
                    marker = null;
                }
            }
            base.Dispose(disposing);
        }
        protected override void OnParentChanged(EventArgs e) {
            base.OnParentChanged(e);
            Form form = FindForm();
            if (ownerForm == form) return;
            if (ownerForm != null) ownerForm.Resize -= OwnerResized;
            ownerForm = form;
            if (ownerForm != null) ownerForm.Resize += OwnerResized;
            UpdateSweep();
        }
        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); UpdateSweep(); }
        protected override void OnHandleDestroyed(EventArgs e) { StopSweep(); base.OnHandleDestroyed(e); }
        protected override void OnVisibleChanged(EventArgs e) { base.OnVisibleChanged(e); UpdateSweep(); }
        private void OwnerResized(object sender, EventArgs e) { UpdateSweep(); }
        private bool AnimateFill {
            get { return animateProgress && (Style == ProgressBarStyle.Marquee || (Value > Minimum && Value < Maximum)); }
        }
        private Rectangle SweepBounds() {
            return marker != null || Style == ProgressBarStyle.Marquee ? ClientRectangle : FillBounds(Ink.LayoutScale);
        }
        private void StopSweep() {
            if (!sweepClock.IsRunning) return;
            sweepClock.Reset();
            sweepTimer.Stop();
            Invalidate(SweepBounds());
        }
        private void UpdateSweep() {
            if (!IsHandleCreated || !Visible || ownerForm == null ||
                ownerForm.WindowState == FormWindowState.Minimized || (!AnimateFill && marker == null)) {
                StopSweep();
                return;
            }
            long now = Stopwatch.GetTimestamp();
            if (now >= checkMotionAfter) {
                motionAllowed = MotionAllowed();
                checkMotionAfter = now + Stopwatch.Frequency;
            }
            if (!motionAllowed) { StopSweep(); return; }
            if (sweepClock.IsRunning) return;
            if (sweepTimer == null) {
                sweepTimer = new AnimationClock(this);
                sweepTimer.Tick += delegate {
                    UpdateSweep();
                    if (sweepClock.IsRunning) Invalidate(SweepBounds());
                };
            }
            sweepClock.Restart();
            sweepTimer.Start();
        }
        protected override void WndProc(ref Message message) {
            int id = message.Msg;
            base.WndProc(ref message);
            if (id == 0x0402 || id == 0x0406 || id == 0x040A || id == 0x0401) {
                UpdateSweep();
                Invalidate();
            }
        }
        private Rectangle TrackBounds(float s) {
            Rectangle trackBounds = ClientRectangle;
            if (marker != null) {
                int inset = Math.Max(0, Height - (int)Math.Round(18 * s));
                trackBounds.Y += inset;
                trackBounds.Height -= inset;
            }
            return trackBounds;
        }
        private static Rectangle InnerBounds(Rectangle trackBounds, float s) {
            int pad = Ink.Setup ? 0 : (int)(3 * s);
            trackBounds.Inflate(-pad,-pad);
            return trackBounds;
        }
        private Rectangle FillBounds(float s) { return FillBounds(InnerBounds(TrackBounds(s), s)); }
        private Rectangle FillBounds(Rectangle inner) {
            if (inner.Width <= 0 || inner.Height <= 0 || Maximum <= Minimum) return Rectangle.Empty;
            double fraction = (Value - Minimum) / (double)(Maximum - Minimum);
            int width = (int)Math.Round(inner.Width * Math.Max(0, Math.Min(1, fraction)));
            return new Rectangle(RightToLeft == RightToLeft.Yes ? inner.Right - width : inner.Left, inner.Top, width, inner.Height);
        }
        private void PaintProgressFill(Graphics graphics, Rectangle fill, float scale) {
            bool rtl = RightToLeft == RightToLeft.Yes;
            if (SystemInformation.HighContrast) {
                graphics.FillRectangle(SystemBrushes.Highlight, fill);
                return;
            }
            if (Ink.Setup) { using (var green = new SolidBrush(Ink.Green)) graphics.FillRectangle(green,fill); return; }
            using (LinearGradientBrush brush = new LinearGradientBrush(fill, rtl ? FillEnd : FillStart, rtl ? FillStart : FillEnd, LinearGradientMode.Horizontal))
                graphics.FillRectangle(brush, fill);
            if (!sweepClock.IsRunning || !AnimateFill) return;
            float band = Math.Min(fill.Width, Math.Max(20 * scale, fill.Width * .38f));
            float phase = (sweepClock.ElapsedMilliseconds % SweepDuration) / (float)SweepDuration;
            float offset = phase * (fill.Width + band) - band;
            if (rtl) offset = fill.Width - offset - band;
            RectangleF moving = new RectangleF(fill.Left + offset, fill.Top, band, fill.Height);
            RectangleF lit = RectangleF.Intersect(fill, moving);
            if (lit.Width <= 0) return;
            Color light = Color.FromArgb(210, 207, 255, 252);
            using (LinearGradientBrush glow = new LinearGradientBrush(moving, Color.FromArgb(0, light), light, LinearGradientMode.Horizontal)) {
                glow.SetSigmaBellShape(.5f);
                graphics.FillRectangle(glow, lit);
            }
        }
        private void PaintMarker(Graphics graphics, Rectangle track, Rectangle inner, float edge, float scale) {
            float maxHeight = (track.Top + 2 * scale) / (1 + BreathStretch);
            float width = Math.Min(224 * scale, Math.Min(inner.Width, maxHeight * marker.Width / marker.Height));
            double phase = (sweepClock.ElapsedMilliseconds % BreathDuration) * (2 * Math.PI / BreathDuration);
            float breathScale = 1 + BreathStretch * (float)(1 - Math.Cos(phase)) / 2;
            float height = width * marker.Height / marker.Width * breathScale;
            float left = Math.Max(inner.Left, Math.Min(inner.Right - width, edge - width / 2));
            RectangleF position = new RectangleF(left, track.Top - height + 2 * scale, width, height);
            graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
            graphics.DrawImage(marker, position, new RectangleF(0, 0, marker.Width, marker.Height), GraphicsUnit.Pixel);
        }
        protected override void OnPaint(PaintEventArgs e) {
            Graphics g = e.Graphics; float s = Ink.Scale(g);
            using (Brush background = new SolidBrush(Parent == null ? Ink.Canvas : Parent.BackColor)) g.FillRectangle(background, e.ClipRectangle);
            Rectangle trackBounds = TrackBounds(s);
            RectangleF bounds = new RectangleF(s / 2, trackBounds.Top + s / 2, Math.Max(1, Width - s), Math.Max(1, trackBounds.Height - s));
            using (GraphicsPath outline = Ink.Cut(bounds, 5 * s))
            using (Brush track = new SolidBrush(Ink.Surface))
            using (Pen border = new Pen(Ink.Line, s)) {
                g.FillPath(track, outline); g.DrawPath(border, outline);
            }
            Rectangle inner = InnerBounds(trackBounds, s);
            if (inner.Width <= 0 || inner.Height <= 0) return;
            bool marquee = Style == ProgressBarStyle.Marquee;
            Rectangle fill = marquee ? Rectangle.Empty : FillBounds(inner);
            if (marquee) {
                using (HatchBrush activity = new HatchBrush(HatchStyle.ForwardDiagonal, Color.FromArgb(35, Ink.Cyan), Ink.Raised)) g.FillRectangle(activity, inner);
                if (sweepClock.IsRunning && AnimateFill) {
                    float phase = (sweepClock.ElapsedMilliseconds % SweepDuration) / (float)SweepDuration;
                    float band = Math.Max(24 * s, inner.Width * .25f);
                    float position = phase * (inner.Width + band) - band;
                    if (RightToLeft == RightToLeft.Yes) position = inner.Width - position - band;
                    GraphicsState saved = g.Save(); g.SetClip(inner);
                    RectangleF moving = new RectangleF(inner.Left + position, inner.Top, band, inner.Height);
                    using (LinearGradientBrush glow = new LinearGradientBrush(moving, Color.FromArgb(32, FillEnd), Ink.Cyan, LinearGradientMode.Horizontal)) {
                        glow.SetSigmaBellShape(.54f);
                        g.FillRectangle(glow, moving);
                    }
                    g.Restore(saved);
                }
            } else {
                if (fill.Width > 0 && fill.IntersectsWith(e.ClipRectangle)) PaintProgressFill(g, fill, s);
            }
            if (marker != null && trackBounds.Top > 0 && e.ClipRectangle.Top < trackBounds.Top + 2 * s) {
                float edge = marquee ? inner.Left + inner.Width / 2f
                    : (RightToLeft == RightToLeft.Yes ? inner.Right - fill.Width : inner.Left + fill.Width);
                PaintMarker(g, trackBounds, inner, edge, s);
            }
        }
    }

    public class Panel : System.Windows.Forms.Panel {
        public string PreviewRole { get; set; }
        public int SidebarDividerY { get; set; }
        public int StageNumber { get; set; }
        public int StageCount { get; set; }
        public Label PageHeading { get; set; }
        private Label question;
        private AnimationClock revealTimer;
        private readonly Stopwatch revealClock = new Stopwatch();
        private readonly List<Control> revealAnswers = new List<Control>();
        private Bitmap answerFrame;
        private bool capturingAnswerFrame;
        private int pageUpdateDepth;
        private IntPtr pageRedrawHandle;
        private Point questionHome;
        private Point questionCenter;
        private RectangleF questionInk;
        private float questionReveal = 1f;
        private const int TextFadeDuration = 160;
        private const int ReadingPauseDuration = 150;
        private const int RiseStart = TextFadeDuration + ReadingPauseDuration;
        private const int RiseDuration = 180;
        private const int AnswersStart = RiseStart + 60;
        private const int AnswersDuration = 170;
        public bool QuestionRevealActive { get { return revealClock.IsRunning; } }
        public float QuestionTextOpacity { get; private set; }
        public float QuestionBloom { get; private set; }
        public float AnswerRevealOpacity { get; private set; }
        public int AnswerRevealOffset { get; private set; }
        [DllImport("user32.dll")] private static extern bool SystemParametersInfo(uint action, uint parameter, out int value, uint flags);
        [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")] private static extern bool RedrawWindow(IntPtr window, IntPtr rect, IntPtr region, uint flags);
        private const int SetRedrawMessage = 0x000B;
        private const uint RedrawPage = 0x0001 | 0x0004 | 0x0080 | 0x0400;
        public Panel() {
            DoubleBuffered = true;
            SetStyle(ControlStyles.ResizeRedraw, true);
            BackColor = Ink.Canvas;
            QuestionTextOpacity = AnswerRevealOpacity = 1f;
        }
        public void BeginPageUpdate() {
            if (pageUpdateDepth++ == 0 && IsHandleCreated && Visible) {
                // Native edit controls can repaint immediately while WinForms
                // removes the old page and lays out its replacement.
                pageRedrawHandle = Handle;
                SendMessage(pageRedrawHandle, SetRedrawMessage, IntPtr.Zero, IntPtr.Zero);
            }
        }
        public void EndPageUpdate() {
            if (--pageUpdateDepth != 0) return;
            if (pageRedrawHandle != IntPtr.Zero && IsHandleCreated && Handle == pageRedrawHandle) {
                SendMessage(Handle, SetRedrawMessage, new IntPtr(1), IntPtr.Zero);
                RedrawWindow(Handle, IntPtr.Zero, IntPtr.Zero, RedrawPage);
            }
            pageRedrawHandle = IntPtr.Zero;
        }
        public void SetQuestion(Label heading) {
            FinishQuestionReveal();
            if (question != null && !question.IsDisposed) question.QuestionTitle = false;
            question = heading;
            if (question != null) question.QuestionTitle = true;
            Invalidate();
        }
        public void RevealQuestion() {
            FinishQuestionReveal();
            int animations;
            if (question == null || !Visible || SystemInformation.HighContrast ||
                ClientSize.Width <= 0 || ClientSize.Height <= 0 ||
                !SystemParametersInfo(0x1042, 0, out animations, 0) || animations == 0) return;
            CloseDropDowns();
            // A composite control can contain native windows. Its DrawToBitmap
            // frame may be incomplete while WinForms is creating or showing them.
            foreach (Control child in Controls)
                if (child != question && child.Visible && child.HasChildren) return;
            try { answerFrame = CaptureAnswers(); }
            catch (ArgumentException) { revealAnswers.Clear(); return; }
            catch (ExternalException) { revealAnswers.Clear(); return; }
            questionHome = question.Location;
            questionCenter = new Point(Math.Max(0, (ClientSize.Width - question.Width) / 2),
                Math.Max(0, (ClientSize.Height - question.Height) / 2));
            questionInk = question.MeasureQuestionInk();
            if (revealTimer == null) {
                revealTimer = new AnimationClock(this);
                revealTimer.Tick += RevealQuestionFrame;
            }
            // WinForms child windows paint opaquely. Fade a snapshot while the
            // real controls wait at their final positions with their state intact.
            SuspendLayout();
            foreach (Control child in revealAnswers) child.Hide();
            ResumeLayout(false);
            revealClock.Restart();
            RevealQuestionFrame(this, EventArgs.Empty);
            revealTimer.Start();
        }
        private Bitmap CaptureAnswers() {
            Rectangle viewport = ClientRectangle;
            Bitmap frame = new Bitmap(viewport.Width, viewport.Height, PixelFormat.Format32bppPArgb);
            capturingAnswerFrame = true;
            try {
                using (Graphics graphics = Graphics.FromImage(frame)) {
                    for (int i = Controls.Count - 1; i >= 0; i--) {
                        Control child = Controls[i];
                        if (child == question || !child.Visible) continue;
                        revealAnswers.Add(child);
                        if (child.Width <= 0 || child.Height <= 0 || !viewport.IntersectsWith(child.Bounds)) continue;
                        using (Bitmap answer = new Bitmap(child.Width, child.Height, PixelFormat.Format24bppRgb)) {
                            ComboBox combo = child as ComboBox;
                            if (combo != null && combo.DropDownStyle == ComboBoxStyle.DropDownList) {
                                using (Graphics selection = Graphics.FromImage(answer)) combo.PaintSelection(selection);
                            } else child.DrawToBitmap(answer, new Rectangle(Point.Empty, child.Size));
                            graphics.DrawImageUnscaled(answer, child.Left, child.Top);
                        }
                    }
                }
                return frame;
            } catch {
                frame.Dispose();
                throw;
            } finally { capturingAnswerFrame = false; }
        }
        private static float EaseReveal(double time) {
            float progress = (float)Math.Max(0, Math.Min(1, time));
            return progress * progress * (3 - 2 * progress);
        }
        private void RevealQuestionFrame(object sender, EventArgs e) {
            double elapsed = revealClock.Elapsed.TotalMilliseconds;
            if (!Visible || elapsed >= AnswersStart + AnswersDuration) { FinishQuestionReveal(); return; }
            if (elapsed < RiseStart && QuestionTextOpacity == 1f && QuestionBloom == 1f) return;
            float rise = EaseReveal((elapsed - RiseStart) / RiseDuration);
            question.Location = new Point(questionCenter.X + (int)Math.Round((questionHome.X - questionCenter.X) * rise),
                questionCenter.Y + (int)Math.Round((questionHome.Y - questionCenter.Y) * rise));
            QuestionTextOpacity = EaseReveal(elapsed / TextFadeDuration);
            QuestionBloom = EaseReveal(elapsed / 150) * (1 - rise);
            AnswerRevealOpacity = EaseReveal((elapsed - AnswersStart) / AnswersDuration);
            AnswerRevealOffset = (int)Math.Round((1 - AnswerRevealOpacity) * 52 * Ink.LayoutScale);
            questionReveal = rise;
            question.RevealText = QuestionTextOpacity;
            Invalidate();
        }
        public void FinishQuestionReveal() {
            if (!revealClock.IsRunning) return;
            revealTimer.Stop();
            revealClock.Reset();
            questionReveal = 1f;
            QuestionTextOpacity = AnswerRevealOpacity = 1f;
            QuestionBloom = 0f;
            AnswerRevealOffset = 0;
            if (answerFrame != null) { answerFrame.Dispose(); answerFrame = null; }
            questionInk = RectangleF.Empty;
            SuspendLayout();
            if (question != null && !question.IsDisposed) {
                question.Location = questionHome;
                question.RevealText = 1f;
            }
            foreach (Control child in revealAnswers) {
                if (!child.IsDisposed && child.Parent == this) child.Show();
            }
            revealAnswers.Clear();
            ResumeLayout(false);
            Invalidate();
        }
        protected override void Dispose(bool disposing) {
            if (disposing) {
                if (wheelTimer != null) { wheelTimer.Dispose(); wheelTimer = null; }
                if (revealTimer != null) { revealTimer.Dispose(); revealTimer = null; }
                if (answerFrame != null) { answerFrame.Dispose(); answerFrame = null; }
                questionInk = RectangleF.Empty;
            }
            base.Dispose(disposing);
        }
        private void PaintQuestionHalo(Graphics graphics) {
            float strength = QuestionBloom * QuestionTextOpacity;
            if (strength <= 0f || questionInk.IsEmpty) return;
            RectangleF bounds = questionInk;
            bounds.Offset(question.Left, question.Top);
            bounds.Inflate(50f * Ink.LayoutScale, 40f * Ink.LayoutScale);
            using (GraphicsPath shape = new GraphicsPath()) {
                shape.AddEllipse(bounds);
                using (PathGradientBrush halo = new PathGradientBrush(shape)) {
                    halo.CenterPoint = new PointF(bounds.X + bounds.Width/2f, bounds.Y + bounds.Height/2f);
                    halo.InterpolationColors = new ColorBlend {
                        Colors = new Color[] { Color.FromArgb(0, Ink.Cyan), Color.FromArgb((int)(7 * strength), Ink.Cyan),
                            Color.FromArgb((int)(29 * strength), Ink.Cyan), Color.FromArgb((int)(67 * strength), Ink.Cyan) },
                        Positions = new float[] { 0f, .28f, .64f, 1f }
                    };
                    graphics.FillPath(halo, shape);
                }
            }
        }
        public void CloseDropDowns() { CloseDropDowns(this); }
        private static void CloseDropDowns(Control parent) {
            foreach (Control child in parent.Controls) {
                ComboBox combo = child as ComboBox;
                if (combo != null && combo.IsHandleCreated && combo.DroppedDown) combo.DroppedDown = false;
                if (child.HasChildren) CloseDropDowns(child);
            }
        }
        public void PrepareNativeControls() { PrepareNativeControls(this); }
        private static void PrepareNativeControls(Control parent) {
            IntPtr handle = parent.Handle;
            foreach (Control child in parent.Controls) PrepareNativeControls(child);
        }
        private readonly Stopwatch wheelClock = new Stopwatch();
        private AnimationClock wheelTimer;
        private double wheelTarget;
        private int wheelOrigin, wheelPosition, wheelDirection;

        public void CancelSmoothScroll() {
            if (wheelTimer != null) wheelTimer.Stop();
            wheelClock.Reset();
            wheelPosition = -AutoScrollPosition.Y;
            wheelTarget = wheelPosition;
            wheelDirection = 0;
        }
        private int MaximumWheelPosition() {
            return Math.Max(0, DisplayRectangle.Height - ClientSize.Height);
        }
        private void ApplyWheelPosition(double position) {
            Point current = AutoScrollPosition;
            AutoScrollPosition = new Point(-current.X, (int)Math.Round(position));
            wheelPosition = -AutoScrollPosition.Y;
        }
        private void SmoothWheel(int delta) {
            int lines = SystemInformation.MouseWheelScrollLines;
            if (delta == 0 || lines == 0 || !VerticalScroll.Visible) return;
            int current = -AutoScrollPosition.Y;
            int direction = Math.Sign(delta);
            // A reversal drops unused momentum. Small wheel deltas still accumulate
            // across frames, even when an individual delta is less than one pixel.
            if (current != wheelPosition || direction != wheelDirection) wheelTarget = current;
            wheelDirection = direction;
            wheelOrigin = wheelPosition = current;
            double distance = lines < 0 ? ClientSize.Height : lines * 24 * Ink.LayoutScale;
            wheelTarget = Math.Max(0, Math.Min(MaximumWheelPosition(), wheelTarget - delta * distance / 120));
            int animations;
            if (SystemInformation.HighContrast || !SystemParametersInfo(0x1042, 0, out animations, 0) || animations == 0 || Math.Round(wheelTarget) == current) {
                if (wheelTimer != null) wheelTimer.Stop();
                ApplyWheelPosition(wheelTarget);
                return;
            }
            if (wheelTimer == null) {
                wheelTimer = new AnimationClock(this);
                wheelTimer.Tick += SmoothWheelFrame;
            }
            wheelClock.Restart();
            wheelTimer.Start();
        }
        private void SmoothWheelFrame(object sender, EventArgs e) {
            if (!IsHandleCreated || !AutoScroll || !Visible || !VerticalScroll.Visible || -AutoScrollPosition.Y != wheelPosition) {
                CancelSmoothScroll();
                return;
            }
            wheelTarget = Math.Min(wheelTarget, MaximumWheelPosition());
            double progress = Math.Min(1, wheelClock.Elapsed.TotalMilliseconds / 180);
            double remaining = 1 - progress;
            ApplyWheelPosition(wheelTarget + (wheelOrigin - wheelTarget) * remaining * remaining * remaining);
            if (progress == 1) {
                wheelTimer.Stop();
                wheelClock.Reset();
            }
        }
        protected override void WndProc(ref Message message) {
            // The dropdown has its own native window. Close it before moving
            // the scrolling page so it cannot be left at the old coordinates.
            if (AutoScroll && (message.Msg == 0x020A || message.Msg == 0x0115 || message.Msg == 0x0114)) {
                FinishQuestionReveal();
                CloseDropDowns();
                if (message.Msg == 0x020A && VerticalScroll.Visible) {
                    SmoothWheel(unchecked((short)(message.WParam.ToInt64() >> 16)));
                    message.Result = IntPtr.Zero;
                    return;
                }
                CancelSmoothScroll();
            }
            base.WndProc(ref message);
        }
        protected override void OnPaint(PaintEventArgs e) {
            base.OnPaint(e);
            if (capturingAnswerFrame) return;
            Graphics g = e.Graphics; float s = Ink.Scale(g);
            if (PreviewRole == "header") { using (var border = new Pen(Ink.Line)) g.DrawLine(border,0,Height-1,Width,Height-1); }
            if (PageHeading != null && !PageHeading.IsDisposed) {
                if (question != null) PaintQuestionHalo(g);
                float left = 28 * s, right = Math.Max(left, Width - 28 * s);
                float y = PageHeading.Bottom + 4 * s;
                bool rtl = RightToLeft == RightToLeft.Yes;
                float edge = rtl ? right : left, direction = rtl ? -1 : 1;
                float line = (right - left) * (question == null ? 1 : questionReveal);
                using (Pen subtle = new Pen(Ink.Line, s)) g.DrawLine(subtle, edge, y, edge + direction * line, y);
                using (Pen accent = new Pen(Ink.Cyan, 2 * s))
                    g.DrawLine(accent, edge, y, edge + direction * Math.Min(line, 42 * s), y);
            }
            if (PreviewRole == "sidebar") {
                float dividerY = SidebarDividerY > 0 ? SidebarDividerY : 111 * s;
                using (Pen line = new Pen(Ink.Line, s)) {
                    g.DrawLine(line, Width - s, 0, Width - s, Height);
                    g.DrawLine(line, 24 * s, dividerY, Width - 24 * s, dividerY);
                }
                using (Brush accent = new SolidBrush(Ink.Cyan)) g.FillRectangle(accent, 24 * s, dividerY - s, 30 * s, 2 * s);
                using (Pen bracket = new Pen(Ink.Red, 2 * s)) g.DrawLines(bracket, new PointF[] {
                    new PointF(Width - 30 * s, 12 * s), new PointF(Width - 12 * s, 12 * s), new PointF(Width - 12 * s, 28 * s) });
                int lastStepBottom = 0;
                foreach (Control child in Controls) {
                    Label step = child as Label;
                    if (step != null && step.PreviewStep && step.Visible) lastStepBottom = Math.Max(lastStepBottom, step.Bottom);
                }
                if (Height - 61 * s > lastStepBottom + 12 * s) {
                    using (Pen line = new Pen(Ink.Line, s)) g.DrawLine(line, 24 * s, Height - 61 * s, Width - 24 * s, Height - 61 * s);
                    if (Theme.DesignPreview) {
                        using (Font font = new Font("Segoe UI", 10f * s, FontStyle.Bold, GraphicsUnit.Pixel))
                            TextRenderer.DrawText(g, "DESIGN PREVIEW", font, new Rectangle((int)(24 * s), Height - (int)(49 * s), Width - (int)(48 * s), (int)(26 * s)), Ink.Muted, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
                    }
                }
            } else if (PreviewRole == "footer" || PreviewRole == "budget") {
                using (Pen line = new Pen(Ink.Line, s)) g.DrawLine(line, 0, 0, Width, 0);
                if (PreviewRole == "footer" && StageCount > 0) {
                    float width = (Width - (StageCount - 1) * 2 * s) / StageCount;
                    using (Brush done = new SolidBrush(Ink.Cyan))
                    using (Brush current = new SolidBrush(Ink.Red)) {
                        for (int i = 0; i < StageNumber; i++) {
                            float x = i * (width + 2 * s);
                            if (RightToLeft == RightToLeft.Yes) x = Width - width - x;
                            g.FillRectangle(i == StageNumber - 1 ? current : done, x, 0, width, 2 * s);
                        }
                    }
                }
                if (PreviewRole == "budget" && Ink.Setup) {
                    using (var border = new Pen(Ink.Line)) g.DrawRectangle(border,0,0,Width-1,Height-1);
                } else if (PreviewRole == "budget") {
                    using (Pen accent = new Pen(Ink.Cyan, s)) g.DrawLine(accent, 28 * s, 0, 75 * s, 0);
                }
            }
            if (answerFrame != null && AnswerRevealOpacity > 0f) {
                using (ImageAttributes opacity = new ImageAttributes()) {
                    opacity.SetColorMatrix(new ColorMatrix { Matrix33 = AnswerRevealOpacity });
                    var destination = new Rectangle(AnswerRevealOffset, 0, answerFrame.Width, answerFrame.Height);
                    g.DrawImage(answerFrame, destination, 0, 0, answerFrame.Width, answerFrame.Height,
                        GraphicsUnit.Pixel, opacity);
                }
            }
        }
    }
    public class Label : System.Windows.Forms.Label {
        public bool PreviewStep { get; set; }
        public bool ActiveStep { get; set; }
        public bool PreviousStep { get; set; }
        internal bool QuestionTitle { get; set; }
        private float revealText = 1f;
        internal float RevealText { set { if (revealText != value) { revealText = value; Invalidate(); } } }
        public Label() { DoubleBuffered = true; ForeColor = Ink.Text; BackColor = Color.Transparent; }
        private void PaintQuestion(Graphics graphics, Color ink) {
            graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
            using (StringFormat format = new StringFormat { Alignment = StringAlignment.Near, LineAlignment = StringAlignment.Center }) {
                if (RightToLeft == RightToLeft.Yes) format.FormatFlags |= StringFormatFlags.DirectionRightToLeft;
                RectangleF bounds = ClientRectangle;
                using (Brush text = new SolidBrush(ink))
                    graphics.DrawString(Text, Font, text, bounds, format);
            }
        }
        // The occupied pixels account for shaping, side bearings, wrapping, RTL and clipping.
        // Measure once per reveal with the exact foreground painter and device DPI.
        internal RectangleF MeasureQuestionInk() {
            int width = ClientSize.Width, height = ClientSize.Height;
            if (width <= 0 || height <= 0 || String.IsNullOrWhiteSpace(Text)) return RectangleF.Empty;
            using (Bitmap mask = new Bitmap(width, height, PixelFormat.Format32bppArgb)) {
                using (Graphics display = CreateGraphics()) mask.SetResolution(display.DpiX, display.DpiY);
                using (Graphics glyphs = Graphics.FromImage(mask)) PaintQuestion(glyphs, Color.White);
                BitmapData data = mask.LockBits(ClientRectangle, ImageLockMode.ReadOnly, mask.PixelFormat);
                try {
                    byte[] pixels = new byte[data.Stride * height];
                    Marshal.Copy(data.Scan0, pixels, 0, pixels.Length);
                    int left = width, right = -1, top = height, bottom = -1;
                    for (int y = 0; y < height; y++) {
                        for (int x = 0; x < width; x++) {
                            if (pixels[y * data.Stride + x * 4 + 3] < 24) continue;
                            left = Math.Min(left, x); right = Math.Max(right, x);
                            top = Math.Min(top, y); bottom = y;
                        }
                    }
                    return right >= left ? RectangleF.FromLTRB(left, top, right+1, bottom+1) : RectangleF.Empty;
                } finally { mask.UnlockBits(data); }
            }
        }
        protected override void OnPaint(PaintEventArgs e) {
            if (QuestionTitle && !SystemInformation.HighContrast) {
                PaintQuestion(e.Graphics, Color.FromArgb((int)(255 * revealText), ForeColor)); return;
            }
            if (PreviewStep) {
                float s = Ink.Scale(e.Graphics);
                bool rtl = RightToLeft == RightToLeft.Yes;
                int split = Text.IndexOf("  ", StringComparison.Ordinal);
                if (split < 0) { base.OnPaint(e); return; }
                int gutter = (int)(34 * s);
                int gap = (int)(6 * s);
                Rectangle number = new Rectangle(rtl ? Width - gutter : 0, 0, gutter, Height);
                Rectangle title = new Rectangle(rtl ? gap : gutter, 0, Math.Max(1, Width - gutter - gap), Height);
                if (ActiveStep) {
                    using (GraphicsPath path = Ink.Cut(new RectangleF(0, 0, Width - s, Height - s), 7 * s))
                    using (Brush fill = new SolidBrush(Ink.Raised))
                    using (Pen edge = new Pen(Ink.Line, s)) {
                        e.Graphics.FillPath(fill, path); e.Graphics.DrawPath(edge, path);
                    }
                    using (Brush bar = new SolidBrush(Ink.Cyan)) e.Graphics.FillRectangle(bar, rtl ? Width - 3 * s : 0, 0, 3 * s, Height);
                }
                using (Font digits = new Font("Consolas", Font.Size, FontStyle.Regular, Font.Unit))
                    TextRenderer.DrawText(e.Graphics, Text.Substring(0, split), digits, number,
                        ActiveStep || PreviousStep ? Ink.Cyan : Ink.Muted,
                        TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                TextRenderer.DrawText(e.Graphics, Text.Substring(split + 2), Font, title, ForeColor, Ink.Flags(this, true));
                return;
            }
            base.OnPaint(e);
        }
    }
    public sealed class BlockingWarning : Label {
        public BlockingWarning() {
            AccessibleRole = AccessibleRole.Alert;
            UseMnemonic = false;
        }
        protected override void OnPaintBackground(PaintEventArgs e) {
            base.OnPaintBackground(e);
            float s = Ink.Scale(e.Graphics);
            var bounds = new RectangleF(s, s, Width - 2 * s, Height - 2 * s);
            if (bounds.Width <= 0 || bounds.Height <= 0) return;
            using (GraphicsPath frame = Ink.Cut(bounds, 8 * s))
            using (Brush fill = new SolidBrush(Color.FromArgb(58, 23, 36)))
            using (Pen border = new Pen(Ink.Red, s)) {
                e.Graphics.FillPath(fill, frame);
                e.Graphics.DrawPath(border, frame);
            }
            float x = RightToLeft == RightToLeft.Yes ? Width - 4 * s : s;
            using (Brush accent = new SolidBrush(Ink.Red))
                e.Graphics.FillRectangle(accent, x, 9 * s, 3 * s, Math.Max(0, Height - 18 * s));
        }
    }
    public class TextBox : System.Windows.Forms.TextBox {
        public TextBox() { BackColor = Ink.Surface; ForeColor = Ink.Text; BorderStyle = BorderStyle.FixedSingle; }
    }

    public sealed class LogTextBox : TextBox {
        private const int SetRedraw = 0x000B;
        private const int LineScroll = 0x00B6;
        private const int GetFirstVisibleLine = 0x00CE;
        private const int VerticalScrollBar = 1;
        private const uint RangePageAndPosition = 0x0007;
        private const uint RedrawClientAndFrame = 0x0001 | 0x0004 | 0x0400;

        [StructLayout(LayoutKind.Sequential)]
        private struct ScrollInfo {
            internal uint Size, Mask;
            internal int Min, Max;
            internal uint Page;
            internal int Position, TrackPosition;
        }

        [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")] private static extern bool GetScrollInfo(IntPtr window, int bar, ref ScrollInfo info);
        [DllImport("user32.dll")] private static extern bool RedrawWindow(IntPtr window, IntPtr rect, IntPtr region, uint flags);

        private int FirstVisibleLine() {
            return SendMessage(Handle, GetFirstVisibleLine, IntPtr.Zero, IntPtr.Zero).ToInt32();
        }

        public void AppendLog(string text) {
            if (String.IsNullOrEmpty(text)) return;
            int selectionStart = SelectionStart;
            int selectionEnd = selectionStart + SelectionLength;
            int firstCharacter = Math.Max(0, GetFirstCharIndexFromLine(FirstVisibleLine()));
            var scroll = new ScrollInfo { Size = (uint)Marshal.SizeOf(typeof(ScrollInfo)), Mask = RangePageAndPosition };
            bool scrollable = GetScrollInfo(Handle, VerticalScrollBar, ref scroll);
            bool follow = selectionStart == selectionEnd &&
                (!scrollable || scroll.Position + Math.Max(1, (int)scroll.Page) - 1 >= scroll.Max);

            bool redraw = Visible;
            if (redraw) SendMessage(Handle, SetRedraw, IntPtr.Zero, IntPtr.Zero);
            try {
                int removed = 0;
                if (TextLength + text.Length > 20000) {
                    string combined = Text + text;
                    removed = combined.Length - 16000;
                    if (Char.IsLowSurrogate(combined[removed])) removed++;
                    Text = combined.Substring(removed);
                } else {
                    AppendText(text);
                }
                if (follow) {
                    Select(TextLength, 0);
                } else {
                    int start = Math.Max(0, selectionStart - removed);
                    int end = Math.Max(0, selectionEnd - removed);
                    Select(start, end - start);
                }
                // Character offsets keep the same visible text even when old lines are trimmed.
                int line = GetLineFromCharIndex(follow ? TextLength : Math.Max(0, firstCharacter - removed));
                SendMessage(Handle, LineScroll, IntPtr.Zero, new IntPtr(line - FirstVisibleLine()));
            } finally {
                if (redraw) {
                    SendMessage(Handle, SetRedraw, new IntPtr(1), IntPtr.Zero);
                    RedrawWindow(Handle, IntPtr.Zero, IntPtr.Zero, RedrawClientAndFrame);
                }
            }
        }
    }

    public static class Theme {
        public static void UseSetupPalette() {
            if (SystemInformation.HighContrast) return;
            Ink.Setup = true;
            Ink.Canvas = Color.FromArgb(11,15,20);
            Ink.Surface = Color.FromArgb(16,23,30);
            Ink.Raised = Color.FromArgb(24,35,45);
            Ink.Line = Color.FromArgb(41,57,69);
            Ink.Text = Color.FromArgb(239,245,248);
            Ink.Muted = Color.FromArgb(157,178,193);
        }
        internal static bool DesignPreview { get; private set; }
        private static readonly ConditionalWeakTable<Control, Tracking> States = new ConditionalWeakTable<Control, Tracking>();
        [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int length);
        [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)] private static extern int SetWindowTheme(IntPtr window, string subAppName, string subIdList);
        [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        public static void EnableWindowDpi() {
            try { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
            catch (EntryPointNotFoundException) { }
        }
        private sealed class Tracking : IDisposable {
            internal Control Control;
            internal bool Updating;
            internal Tracking(Control control) {
                Control = control;
                control.ControlAdded += Added;
                control.HandleCreated += Created;
                control.ForeColorChanged += Changed;
                control.BackColorChanged += Changed;
                control.Disposed += Disposed;
            }
            private void Added(object sender, ControlEventArgs e) { Track(e.Control); }
            private void Created(object sender, EventArgs e) { DarkNativeControl(Control); }
            private void Changed(object sender, EventArgs e) { Apply(Control); }
            private void Disposed(object sender, EventArgs e) { Dispose(); }
            public void Dispose() {
                Control control = Control; if (control == null) return;
                control.ControlAdded -= Added; control.HandleCreated -= Created; control.ForeColorChanged -= Changed;
                control.BackColorChanged -= Changed; control.Disposed -= Disposed;
                States.Remove(control); Control = null;
            }
        }
        private static bool Same(Color a, int r, int g, int b) { return a.R == r && a.G == g && a.B == b; }
        private static Color Foreground(Color color) {
            if (color.ToArgb() == Ink.Green.ToArgb() || color.ToArgb() == Ink.Cyan.ToArgb() || color.ToArgb() == Ink.Red.ToArgb() || color.ToArgb() == Ink.Yellow.ToArgb() || color.ToArgb() == Ink.Text.ToArgb() || color.ToArgb() == Ink.Muted.ToArgb() || color.ToArgb() == Ink.Disabled.ToArgb()) return color;
            if (Same(color, 67, 225, 225) || Same(color, 0, 89, 103) || Same(color, 0, 108, 119)) return Ink.Cyan;
            if (Same(color, 155, 57, 20) || Same(color, 188, 80, 38)) return Ink.Yellow;
            if (Same(color, 155, 171, 190) || Same(color, 154, 173, 190) || Same(color, 45, 69, 77)) return Ink.Muted;
            if (color.R > 150 && color.R > color.G * 1.6 && color.R > color.B * 1.2) return Ink.Red;
            return Ink.Text;
        }
        private static void Track(Control control) {
            if (control == null || control.IsDisposed) return;
            Tracking state;
            if (!States.TryGetValue(control, out state)) {
                States.Add(control, new Tracking(control));
                DarkNativeControl(control);
            }
            Apply(control);
            foreach (Control child in control.Controls) Track(child);
        }
        private static void Apply(Control control) {
            Tracking state;
            if (control == null || control.IsDisposed || !States.TryGetValue(control, out state) || state.Updating) return;
            state.Updating = true;
            try {
                Panel panel = control as Panel;
                if (control is System.Windows.Forms.Form) control.BackColor = Ink.Canvas;
                else if (panel != null) {
                    if (panel.PreviewRole == "sidebar" || panel.PreviewRole == "budget" || Same(panel.BackColor, 231, 241, 243)) panel.BackColor = Ink.Surface;
                    else panel.BackColor = Ink.Canvas;
                } else if (control is System.Windows.Forms.TextBox || control is System.Windows.Forms.ComboBox || control is System.Windows.Forms.Button || control is System.Windows.Forms.ProgressBar) control.BackColor = Ink.Surface;
                else if (!(control is System.Windows.Forms.Label) && control.BackColor != Color.Transparent) control.BackColor = control.Parent == null ? Ink.Canvas : control.Parent.BackColor;
                // Setting ForeColor on RichEdit also recolors previously formatted text.
                if (!(control is RichTextBox)) control.ForeColor = Foreground(control.ForeColor);
                control.Invalidate();
            } finally { state.Updating = false; }
        }
        private static void DarkNativeControl(Control control) {
            if (control == null || !control.IsHandleCreated || control.IsDisposed) return;
            if (!(control is System.Windows.Forms.Panel) && !(control is TextBoxBase) && !(control is System.Windows.Forms.ComboBox)) return;
            // Per-window theme request only. The class is OS-dependent; failure
            // leaves ordinary native scrolling/input intact. No global ordinals.
            try { SetWindowTheme(control.Handle, "DarkMode_Explorer", null); }
            catch (DllNotFoundException) { } catch (EntryPointNotFoundException) { }
        }
        public static void Attach(Form form, Control sidebar, Control body, Control footer, System.Windows.Forms.Label brand, System.Windows.Forms.Label releaseLabel, System.Windows.Forms.Label[] steps, System.Windows.Forms.Button back, System.Windows.Forms.Button next, System.Windows.Forms.Button cancel, System.Windows.Forms.Button pause, bool designPreview) {
            DesignPreview = designPreview;
            Panel side = sidebar as Panel; if (side != null) side.PreviewRole = "sidebar";
            Panel page = body as Panel; if (page != null) page.PreviewRole = "body";
            Panel foot = footer as Panel; if (foot != null) foot.PreviewRole = "footer";
            Button primary = next as Button; if (primary != null) primary.PreviewRole = "primary";
            Button danger = cancel as Button; if (danger != null) danger.PreviewRole = "danger";
            foreach (System.Windows.Forms.Label step in steps) { Label label = step as Label; if (label != null) { label.PreviewStep = true; label.Padding = new Padding((int)Math.Round(8 * step.Font.SizeInPoints / 9f), 0, 0, 0); } }
            AttachWindow(form); brand.ForeColor = Ink.Cyan; releaseLabel.ForeColor = brand.ForeColor;
            foreach (Control item in form.Controls) { Panel budget = item as Panel; if (budget != null && item != sidebar && item != body && item != footer) { budget.PreviewRole = "budget"; Apply(budget); } }
        }
        public static void AttachWindow(Form form) {
            UpdateScale(form, EventArgs.Empty);
            Track(form);
            form.HandleCreated += DarkCaption;
            form.Shown += DarkCaption;
            form.FontChanged += UpdateScale;
            form.DpiChanged += WindowDpiChanged;
            form.Disposed += UnhookCaption;
            if (form.IsHandleCreated) DarkCaption(form, EventArgs.Empty);
        }
        private static void WindowDpiChanged(object sender, DpiChangedEventArgs e) { UpdateScale(sender, e); }
        private static void UnhookCaption(object sender, EventArgs e) {
            Form form = sender as Form; if (form == null) return;
            form.HandleCreated -= DarkCaption; form.Shown -= DarkCaption; form.FontChanged -= UpdateScale;
            form.DpiChanged -= WindowDpiChanged; form.Disposed -= UnhookCaption;
        }
        private static void UpdateScale(object sender, EventArgs e) {
            Form form = sender as Form; if (form == null) return;
            // Wizard fonts already contain the explicit DPI scale in pixels.
            // SizeInPoints would convert them again using the monitor's DPI.
            float scale = form.AutoScaleMode == AutoScaleMode.Dpi ? form.DeviceDpi / 96f
                : (form.Font.Unit == GraphicsUnit.Pixel ? form.Font.Size / (10f * 96f / 72f) : form.Font.SizeInPoints / 10f);
            Ink.LayoutScale = Math.Max(.75f, Math.Min(4f, scale));
            form.Invalidate(true);
        }
        private static void DarkCaption(object sender, EventArgs e) {
            Form form = sender as Form; if (form == null || !form.IsHandleCreated) return;
            UpdateScale(sender, e);
            if (SystemInformation.HighContrast) return;
            try {
                int enabled = 1; if (DwmSetWindowAttribute(form.Handle, 20, ref enabled, 4) != 0) DwmSetWindowAttribute(form.Handle, 19, ref enabled, 4);
                int caption = ColorTranslator.ToWin32(Ink.Canvas), text = ColorTranslator.ToWin32(Ink.Text), border = ColorTranslator.ToWin32(Ink.Line);
                DwmSetWindowAttribute(form.Handle, 35, ref caption, 4);
                DwmSetWindowAttribute(form.Handle, 36, ref text, 4);
                DwmSetWindowAttribute(form.Handle, 34, ref border, 4);
            } catch (DllNotFoundException) { } catch (EntryPointNotFoundException) { }
        }
        public static void Refresh(Control form) {
            Track(form);
            foreach (Control child in form.Controls) {
                Panel page = child as Panel; if (page == null || page.PreviewRole != "body") continue;
                page.Invalidate();
            }
        }
    }
}
