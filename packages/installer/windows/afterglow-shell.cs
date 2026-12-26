// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Drawing;
using System.Windows.Forms;
using System.Runtime.InteropServices;

namespace Capri.Setup.Cyberpunk {
    // Native buttons provide keyboard navigation, hit testing and accessible
    // names. The host decides whether a requested step is valid.
    public sealed class SetupSteps : Control {
        private int current = -1;
        private string[] titles = new string[0];
        public int Current {
            get { return current; }
            set {
                if (current == value) return;
                current = value;
                foreach (StepButton step in Controls) {
                    step.Active = step.TabIndex == value;
                    if (step.Active) step.Visited = true;
                    step.Invalidate();
                }
                Invalidate();
            }
        }
        public string[] Titles {
            get { return titles; }
            set {
                if (value == null) return;
                if (titles.Length == value.Length) {
                    int i = 0;
                    while (i < titles.Length && titles[i] == value[i]) i++;
                    if (i == titles.Length) return;
                }
                titles = value;
                SuspendLayout();
                try {
                    while (Controls.Count > titles.Length) Controls[Controls.Count-1].Dispose();
                    for (int i = 0; i < titles.Length; i++) {
                        if (i == Controls.Count) {
                            var step = new StepButton { TabIndex = i, Name = "setup-step-" + i };
                            step.Click += delegate {
                                var requested = StepRequested;
                                if (requested != null && step.Enabled && step.Visible && !step.Active)
                                    requested(step, EventArgs.Empty);
                            };
                            Controls.Add(step);
                        }
                        var item = Controls[i];
                        item.Text = titles[i];
                        item.AccessibleName = (i+1).ToString() + ". " + titles[i];
                    }
                } finally { ResumeLayout(false); }
                // Changing the text of fixed-size buttons alone does not queue
                // a layout. Re-measure even when only the language changed.
                PerformLayout();
            }
        }
        public event EventHandler StepRequested;
        public SetupSteps() {
            DoubleBuffered = true; ResizeRedraw = true; TabStop = false;
            AccessibleRole = AccessibleRole.Grouping;
        }
        protected override void OnLayout(LayoutEventArgs e) {
            base.OnLayout(e);
            int count = Controls.Count;
            if (count < 1) return;
            int gap = Height/3, extra = Height + gap;
            int slot = Math.Max(extra, Width/count - gap);
            var sizes = new int[count];
            int space = Width;
            for (int i=0; i<count; i++) {
                int caption = TextRenderer.MeasureText(Controls[i].Text, Controls[i].Font, Size.Empty,
                    TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine).Width;
                sizes[i] = Math.Min(slot, extra + caption + gap);
                space -= sizes[i];
            }
            int x = 0;
            for (int i=0; i<count; i++) {
                Controls[i].SetBounds(x, 0, sizes[i], Height);
                if (i == count-1) break;
                int distance = Math.Max(0, space / (count-i-1));
                x += sizes[i] + distance;
                space -= distance;
            }
            Invalidate();
        }
        protected override void OnPaint(PaintEventArgs e) {
            int gap = Height/3;
            for (int i=1; i<Controls.Count; i++) {
                int left = Controls[i-1].Right + gap, right = Controls[i].Left - gap;
                if (right <= left) continue;
                bool done = i <= Current && ((StepButton)Controls[i-1]).Visited;
                using (var pen = new Pen(done ? Color.FromArgb(24,128,78) : Ink.Line))
                    e.Graphics.DrawLine(pen, left, Height/2, right, Height/2);
            }
        }
        private sealed class StepButton : System.Windows.Forms.Button {
            internal bool Active, Visited;
            private bool hover;
            internal StepButton() {
                FlatStyle = FlatStyle.Flat; FlatAppearance.BorderSize = 0;
                DoubleBuffered = true; ResizeRedraw = true; UseMnemonic = false;
                Cursor = Cursors.Hand;
            }
            protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hover = true; Invalidate(); }
            protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hover = false; Invalidate(); }
            protected override void OnPaint(PaintEventArgs e) {
                var g = e.Graphics;
                bool focus = Focused && ShowFocusCues;
                var flags = TextFormatFlags.NoPadding | TextFormatFlags.VerticalCenter |
                    TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix;
                int box = Height, extra = box + box/3;
                bool contrast = SystemInformation.HighContrast;
                Color highlight = contrast ? SystemColors.Highlight : Ink.Green;
                Color ink = contrast ? SystemColors.WindowText : hover || focus ? Ink.Cyan : Active ? Ink.Text : Ink.Muted;
                Color bg = Active ? highlight : contrast ? SystemColors.Window : Visited ? Color.FromArgb(13,50,37) : Ink.Raised;
                g.Clear(contrast ? SystemColors.Window : Ink.Canvas);
                using (var fill = new SolidBrush(bg)) g.FillRectangle(fill,0,0,box,box);
                TextRenderer.DrawText(g, Visited && !Active ? "✓" : (TabIndex+1).ToString("00"), Font, new Rectangle(0,0,box,box),
                    Active ? (contrast ? SystemColors.HighlightText : Ink.Canvas) : Visited ? highlight : ink, flags | TextFormatFlags.HorizontalCenter);
                TextRenderer.DrawText(g,Text,Font,new Rectangle(extra,0,Math.Max(0,Width-extra),box),ink,flags);
                if (focus) ControlPaint.DrawFocusRectangle(g, ClientRectangle, ink, Ink.Canvas);
            }
        }
    }

    // Paint the nudge inside the control. Moving the control itself would
    // change the scroll range on compact or high-DPI displays.
    public sealed class LicenseChoice : System.Windows.Forms.CheckBox {
        private readonly System.Diagnostics.Stopwatch clock = new System.Diagnostics.Stopwatch();
        private readonly Timer timer = new Timer();
        public bool Highlighted { get { return clock.IsRunning; } }
        public LicenseChoice() {
            DoubleBuffered = true; ResizeRedraw = true; UseMnemonic = false;
            Cursor = Cursors.Hand;
            timer.Interval = 16;
            timer.Tick += delegate {
                if (clock.ElapsedMilliseconds >= 950) StopHighlight();
                else Invalidate();
            };
        }
        public void Highlight() {
            if (Checked || !Visible) return;
            Focus();
            clock.Restart(); timer.Start(); Invalidate();
        }
        private void StopHighlight() { clock.Reset(); timer.Stop(); Invalidate(); }
        protected override void OnCheckedChanged(EventArgs e) {
            if (Checked) StopHighlight();
            base.OnCheckedChanged(e);
        }
        protected override void OnVisibleChanged(EventArgs e) {
            if (!Visible && Highlighted) StopHighlight();
            base.OnVisibleChanged(e);
        }
        protected override void OnPaint(PaintEventArgs e) {
            double ms = clock.Elapsed.TotalMilliseconds;
            double glow = Highlighted ? Math.Max(0, Math.Min(1, (950-ms)/540)) : 0;
            float scale = Ink.Scale(e.Graphics);
            double offset = 0;
            if (Highlighted && ms < 390 && SystemInformation.IsMenuAnimationEnabled && !SystemInformation.HighContrast)
                offset = 5 * Math.Sin(ms * Math.PI / 65) * Math.Pow(1-ms/390, 1.4);
            ChoicePaint.Draw(this, e, true, CheckState, ClientRectangle.Contains(PointToClient(Cursor.Position)),
                Focused && ShowFocusCues, ShowKeyboardCues, 10*scale, (float)Math.Round(offset*scale), glow);
        }
        protected override void Dispose(bool disposing) {
            if (disposing) timer.Dispose();
            base.Dispose(disposing);
        }
    }

    // Animate paint offsets only. A second click never waits for a transition.
    public sealed class SetupTitle : System.Windows.Forms.Label {
        private readonly System.Diagnostics.Stopwatch clock=new System.Diagnostics.Stopwatch();
        private readonly Timer timer=new Timer();
        public SetupTitle(){
            DoubleBuffered=true; UseMnemonic=false; TextAlign=ContentAlignment.MiddleLeft;
            timer.Interval=15;
            timer.Tick+=delegate {
                if(clock.ElapsedMilliseconds>=190 || !Visible) { timer.Stop();clock.Reset(); }
                Invalidate();
            };
        }
        public void Reveal() {
            if(!Visible || SystemInformation.HighContrast || !SystemInformation.IsMenuAnimationEnabled)return;
            clock.Restart();timer.Start();Invalidate();
        }
        protected override void OnPaint(PaintEventArgs e) {
            double progress=clock.IsRunning ? Math.Min(1,clock.Elapsed.TotalMilliseconds/190) : 1;
            double offset=Math.Pow(1-progress,3);
            var position=ClientRectangle;
            position.Y+=(int)Math.Round(offset*4*Ink.Scale(e.Graphics));
            var color=Color.FromArgb((int)(ForeColor.R*(1-.45*offset)),(int)(ForeColor.G*(1-.45*offset)),(int)(ForeColor.B*(1-.45*offset)));
            var flags=TextFormatFlags.NoPadding|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPrefix|TextFormatFlags.SingleLine|TextFormatFlags.EndEllipsis;
            if(RightToLeft==RightToLeft.Yes) flags|=TextFormatFlags.RightToLeft|TextFormatFlags.Right;
            TextRenderer.DrawText(e.Graphics,Text,Font,position,color,flags);
        }
        protected override void Dispose(bool disposing) {
            if(disposing)timer.Dispose();
            base.Dispose(disposing);
        }
    }
    public sealed class SetupFolder : System.Windows.Forms.Button {
        public string Caption { get; set; }
        public SetupFolder() {
            FlatStyle=FlatStyle.Flat; FlatAppearance.BorderSize=0;
            DoubleBuffered=ResizeRedraw=true; UseMnemonic=false; Cursor=Cursors.Hand;
        }
        protected override void OnPaint(PaintEventArgs e) {
            var g=e.Graphics;
            bool focus=Focused && ShowFocusCues;
            bool active=focus || ClientRectangle.Contains(PointToClient(Cursor.Position));
            bool contrast=SystemInformation.HighContrast;
            g.Clear(contrast ? SystemColors.Window : active ? Ink.Raised : Ink.Canvas);
            int pad=Height/6, icon=Height/2;
            var flags=TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding |
                TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix;
            var accent=contrast ? SystemColors.WindowText : active ? Ink.Cyan : Ink.Muted;
            using(var icons=new Font("Segoe MDL2 Assets", Font.Size*1.35f,FontStyle.Regular,Font.Unit))
                TextRenderer.DrawText(g,"\uE8B7",icons,new Rectangle(pad,0,icon,Height),accent,flags);
            int width=Math.Max(1,Width-icon-2*pad);
            TextRenderer.DrawText(g,Caption+"  ›",Font,new Rectangle(pad+icon,0,width,Height/2),
                accent,flags|TextFormatFlags.EndEllipsis);
            TextRenderer.DrawText(g,Text,Font,new Rectangle(pad+icon,Height/2,width,Height/2),
                contrast ? SystemColors.WindowText : Ink.Text,flags|TextFormatFlags.PathEllipsis);
            if(focus) ControlPaint.DrawFocusRectangle(g,ClientRectangle);
        }
    }

    // Present the bundled Markdown as selectable text. Never interpret HTML,
    // execute links, or depend on an external Markdown viewer at install time.
    public sealed class NoticeReader : RichTextBox {
        private void Append(string text, Font font, Color ink) {
            Select(TextLength,0);
            SelectionFont=font;
            SelectionColor=SystemInformation.HighContrast ? SystemColors.WindowText : ink;
            SelectedText=text;
        }
        private static string Inline(string text) {
            return System.Text.RegularExpressions.Regex.Replace(
                text.Replace("`",""), @"\[([^\]]+)\]\(([^)]+)\)", "$1 ($2)");
        }
        public NoticeReader(string source,Font body) {
            Dock=DockStyle.Fill; BorderStyle=BorderStyle.None;
            DetectUrls=false; WordWrap=true; Font=body; RightToLeft=RightToLeft.No;
            BackColor=SystemInformation.HighContrast ? SystemColors.Window : Ink.Canvas;
            ForeColor=SystemInformation.HighContrast ? SystemColors.WindowText : Ink.Text;
            using(var title=new Font(body.FontFamily,body.Size*1.45f,FontStyle.Bold,body.Unit))
            using(var bold=new Font(body,FontStyle.Bold)) {
                bool paragraph=false, table=false;
                foreach(string raw in source.Split('\n')) {
                    string line=raw.Trim();
                    if(line.Length==0) {
                        if(paragraph) Append("\n\n",body,Ink.Text);
                        paragraph=false;
                        table=false;
                    } else if(line.StartsWith("#")) {
                        Append(line.TrimStart('#',' ')+"\n\n",title,Ink.Cyan);
                    } else if(line.StartsWith("|")) {
                        string[] cells=line.Trim('|').Split(new char[]{'|'},2);
                        if(cells.Length!=2 || cells[0].TrimStart().StartsWith("---")) continue;
                        if(!table) {
                            table=true;
                            Append(Inline(cells[0].Trim()+"  ·  "+cells[1].Trim())+"\n\n",bold,Ink.Muted);
                            continue;
                        }
                        Append(Inline(cells[0].Trim())+"\n",bold,Ink.Cyan);
                        Append(Inline(cells[1].Trim())+"\n\n",body,Ink.Text);
                    } else {
                        bool bullet=line.StartsWith("- ");
                        Append((paragraph ? (bullet ? "\n" : " ") : "")+
                            Inline(bullet ? "• "+line.Substring(2) : line),body,Ink.Text);
                        paragraph=true;
                    }
                }
            }
            ReadOnly=true; Select(0,0); ScrollToCaret();
        }
    }
    public sealed class SummaryRow : System.Windows.Forms.Button {
        public string Caption {get;set;}
        public string Glyph {get;set;}
        public SummaryRow() {
            DoubleBuffered=true; ResizeRedraw=true; UseMnemonic=false;
            FlatStyle=FlatStyle.Flat; FlatAppearance.BorderSize=0;
        }
        protected override void OnMouseEnter(EventArgs e){base.OnMouseEnter(e); Invalidate();}
        protected override void OnMouseLeave(EventArgs e){base.OnMouseLeave(e); Invalidate();}
        protected override void OnPaint(PaintEventArgs e) {
            if (SystemInformation.HighContrast) { base.OnPaint(e);return; }
            var g=e.Graphics;
            bool active = ClientRectangle.Contains(PointToClient(Cursor.Position)) || (Focused && ShowFocusCues);
            g.Clear(active ? Ink.Raised : Ink.Canvas);
            int pad=Height/6, icon=Height*2/3, split=Width/4;
            var flags=TextFormatFlags.NoPadding|TextFormatFlags.EndEllipsis|TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix;
            var accent=active ? Ink.Cyan : Ink.Muted;
            using(var pen=new Pen(active?Ink.Cyan:Ink.Line)) g.DrawLine(pen,0,Height-1,Width,Height-1);
            using(var icons=new Font("Segoe MDL2 Assets",Font.Size,FontStyle.Regular,Font.Unit)){
                TextRenderer.DrawText(g,Glyph,icons,new Rectangle(pad,0,icon,Height),accent,flags);
                TextRenderer.DrawText(g,"\uE70F",icons,new Rectangle(Width-icon,0,icon,Height),accent,flags);
            }
            TextRenderer.DrawText(g,Caption,Font,new Rectangle(icon+pad,0,Math.Max(1,split-icon-2*pad),Height),accent,flags);
            TextRenderer.DrawText(g,Text,Font,new Rectangle(split,0,Width-split-icon-pad,Height),Ink.Text,flags);
        }
    }
    public static class SetupWindow {
        [DllImport("user32.dll")] private static extern bool ReleaseCapture();
        [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr handle,int message,IntPtr w,IntPtr l);
        public static void DragFrom(Control c) {
            c.MouseDown+=delegate(object sender, MouseEventArgs e) {
                if(e.Button!=MouseButtons.Left) return;
                Form owner=c.FindForm();
                if(owner!=null) {ReleaseCapture(); SendMessage(owner.Handle,0xA1,(IntPtr)2,IntPtr.Zero);}
            };
        }
    }
}
