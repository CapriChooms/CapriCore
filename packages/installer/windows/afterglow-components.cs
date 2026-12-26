// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace Capri.Setup.Cyberpunk {
    public static class ComponentChoices {
        // Keep the original stable ID and full provider description for setup,
        // while the native combo box only paints the user-facing label.
        public static void FormatVoice(ComboBox picker) {
            picker.FormattingEnabled = true;
            picker.Format += delegate(object sender, ListControlConvertEventArgs e) {
                string item = e.ListItem as string;
                if (item == null) return;
                int split = item.IndexOf(" | ", StringComparison.Ordinal);
                if (split >= 0) e.Value = item.Substring(split + 3);
            };
        }
        public static void FitDropDown(ComboBox picker, int limit) {
            int width = picker.Width;
            foreach (object item in picker.Items)
                width = Math.Max(width, TextRenderer.MeasureText(picker.GetItemText(item), picker.Font).Width + (int)(28 * Ink.LayoutScale));
            picker.DropDownWidth = Math.Min(width, limit);
        }
    }

    // The title and secondary text share the same wrapping rules in measurement
    // and painting. No fixed row height is required for translated captions.
    public sealed class ComponentCaption : Label {
        public string IconName { get; set; }
        public string Detail { get; set; }
        public Font DetailFont { get; set; }

        private int TextHeight(string value, Font font, int width) {
            if (String.IsNullOrEmpty(value)) return 0;
            return TextRenderer.MeasureText(value, font, new Size(Math.Max(1, width), Int32.MaxValue),
                Ink.Flags(this, true) | TextFormatFlags.NoPrefix).Height;
        }

        private int LayoutCaption(Graphics g, int width, float scale) {
            int inset = (int)Math.Round(37 * scale);
            int textWidth = Math.Max(1, width - inset);
            int title = TextHeight(Text, Font, textWidth);
            int detail = TextHeight(Detail, DetailFont, textWidth);
            int gap = detail > 0 ? (int)Math.Round(4 * scale) : 0;
            int height = title + gap + detail;
            if (g == null) return height;
            bool rtl = RightToLeft == RightToLeft.Yes;
            int x = rtl ? 0 : inset, y = (Height - height) / 2;
            TextFormatFlags flags = Ink.Flags(this, true) | TextFormatFlags.NoPrefix;
            TextRenderer.DrawText(g, Text, Font, new Rectangle(x, y, textWidth, title), Ink.Text, flags);
            if (detail > 0)
                TextRenderer.DrawText(g, Detail, DetailFont, new Rectangle(x, y + title + gap, textWidth, detail), Ink.Muted, flags);

            GraphicsState state = g.Save();
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TranslateTransform(rtl ? width - 22 * scale : 0, (Height - 22 * scale) / 2);
            g.ScaleTransform(22 * scale / 24, 22 * scale / 24);
            using (var p = new Pen(Ink.Cyan, 1.7f) { LineJoin = LineJoin.Round, StartCap = LineCap.Round, EndCap = LineCap.Round }) {
                switch (IconName) {
                    case "voiceMode":
                        g.DrawPolygon(p, new[] { new Point(3,9), new Point(7,9), new Point(12,5),
                            new Point(12,19), new Point(7,15), new Point(3,15) });
                        g.DrawArc(p, 6, 6, 12, 12, -42, 84);
                        g.DrawArc(p, 2, 2, 20, 20, -44, 88);
                        break;
                    case "recognition":
                        g.DrawArc(p, 9, 2, 6, 6, 180, 180);
                        g.DrawArc(p, 9, 9, 6, 6, 0, 180);
                        g.DrawLine(p, 9, 5, 9, 12);
                        g.DrawLine(p, 15, 5, 15, 12);
                        g.DrawArc(p, 5, 4, 14, 14, 0, 180);
                        g.DrawLine(p, 12, 18, 12, 22);
                        g.DrawLine(p, 8, 22, 16, 22);
                        break;
                    case "camera":
                        g.DrawRectangle(p, 2, 6, 13, 12);
                        g.DrawLines(p, new[] { new Point(15,10), new Point(22,6), new Point(22,18), new Point(15,14) });
                        break;
                }
            }
            g.Restore(state);
            return height;
        }

        public int MeasureHeight(int width) { return LayoutCaption(null, width, Ink.LayoutScale); }
        protected override void OnPaint(PaintEventArgs e) { LayoutCaption(e.Graphics, Width, Ink.Scale(e.Graphics)); }
        protected override void Dispose(bool disposing) {
            if (disposing && DetailFont != null) { DetailFont.Dispose(); DetailFont = null; }
            base.Dispose(disposing);
        }
    }

    // Keep the native check state, screen reader role, Space key and focus cues.
    public sealed class ComponentSwitch : CheckBox {
        public ComponentSwitch() { Cursor = Cursors.Hand; }
        protected override void OnPaint(PaintEventArgs e) {
            Graphics g = e.Graphics;
            g.Clear(BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float s = Ink.Scale(g);
            float x = (Width - 44 * s) / 2, y = (Height - 24 * s) / 2;
            bool right = Checked != (RightToLeft == RightToLeft.Yes);
            Color track = Checked ? Color.FromArgb(0, 246, 111) : Color.FromArgb(58, 73, 87);
            Color thumb = Checked ? Color.FromArgb(3, 44, 24) : Ink.Text;
            using (var path = new GraphicsPath()) {
                path.AddArc(x, y, 24 * s, 24 * s, 90, 180);
                path.AddArc(x + 20 * s, y, 24 * s, 24 * s, 270, 180);
                path.CloseFigure();
                using (var brush = new SolidBrush(Enabled ? track : Ink.Disabled)) g.FillPath(brush, path);
                if (Enabled && ((Focused && ShowFocusCues) || ClientRectangle.Contains(PointToClient(MousePosition))))
                    using (var pen = new Pen(Ink.Cyan, 2 * s)) g.DrawPath(pen, path);
            }
            using (var brush = new SolidBrush(thumb)) g.FillEllipse(brush, x + (right ? 23 : 3) * s, y + 3 * s, 18 * s, 18 * s);
        }
    }
}
