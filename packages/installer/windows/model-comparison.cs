// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Capri.Setup.Cyberpunk {
    // Keep native radio semantics (including arrow keys and accessible state)
    // for both tab strips. Each strip has its own parent and selection.
    public sealed class ModelTab : System.Windows.Forms.RadioButton {
        private bool hover;
        public string Symbol { get; set; }

        public ModelTab() {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            AutoSize = false;
            Cursor = Cursors.Hand;
            UseMnemonic = false;
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnCheckedChanged(EventArgs e) { Invalidate(); base.OnCheckedChanged(e); }
        protected override void OnPaint(PaintEventArgs e) {
            var g = e.Graphics;
            float scale = Ink.LayoutScale;
            bool keyboard = Focused && ShowFocusCues;
            Color text = Checked ? Color.FromArgb(111, 250, 161) : hover ? Ink.Text : Ink.Muted;
            Color fill = Checked ? Color.FromArgb(16, 54, 39) : hover ? Ink.Raised : Parent.BackColor;
            if (SystemInformation.HighContrast) {
                text = Checked ? SystemColors.HighlightText : SystemColors.WindowText;
                fill = Checked ? SystemColors.Highlight : SystemColors.Window;
            }
            g.Clear(fill);
            if (Checked || keyboard) {
                float line = Math.Max(1f, scale);
                using (var pen = new Pen(keyboard ? Ink.Cyan : Color.FromArgb(100, text), line))
                    g.DrawRectangle(pen, line / 2, line / 2, Width - line, Height - line);
            }
            const TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.WordBreak;
            int margin = (int)Math.Round(6 * scale);
            bool outline = Symbol == "local" || Symbol == "api";
            bool logo = !outline && ModelBrands.Available(Symbol);
            int icon = logo || outline ? (int)Math.Round(26 * scale) : 0;
            Size bounds = new Size(Math.Max(1, Width - margin * 2 - icon), Int32.MaxValue);
            Size size = TextRenderer.MeasureText(g, Text, Font, bounds, flags);
            bool rtl = RightToLeft == RightToLeft.Yes;
            int left = Math.Max(margin, (Width - size.Width - icon) / 2);
            if (logo) {
                int side = (int)Math.Round(22 * scale);
                ModelBrands.Draw(g, Symbol, rtl ? Width - left - side : left, (Height - side) / 2, side);
            } else if (outline) {
                var state = g.Save();
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TranslateTransform(rtl ? Width - left - 16 * scale : left, Height / 2f - 8 * scale);
                g.ScaleTransform(scale, scale);
                using (var p = new Pen(text, 1.25f)) {
                    if (Symbol == "local") {
                        g.DrawRectangle(p, 0, 1, 16, 10);
                        g.DrawLine(p, 8, 11, 8, 14);
                        g.DrawLine(p, 4, 14, 12, 14);
                    } else {
                        g.DrawBezier(p, 4, 13, -1, 13, -1, 6, 4, 6);
                        g.DrawBezier(p, 4, 6, 4, 0, 13, 0, 13, 7);
                        g.DrawBezier(p, 13, 7, 17, 7, 17, 13, 13, 13);
                        g.DrawLine(p, 13, 13, 4, 13);
                    }
                }
                g.Restore(state);
            }
            var area = new Rectangle(margin + (rtl ? 0 : icon), Math.Max(0, (Height - size.Height) / 2),
                bounds.Width, size.Height);
            TextRenderer.DrawText(g, Text, Font, area, text, flags | TextFormatFlags.HorizontalCenter |
                (rtl ? TextFormatFlags.RightToLeft : 0));
        }
    }

    public sealed class ModelCard : System.Windows.Forms.Panel {
        public ModelCard() {
            DoubleBuffered = true;
            SetStyle(ControlStyles.ResizeRedraw, true);
        }

        protected override void OnPaintBackground(PaintEventArgs e) {
            var g = e.Graphics;
            if (Width < 2 || Height < 2) return;
            if (Name == "model-card" && !SystemInformation.HighContrast) {
                using (var gradient = new LinearGradientBrush(ClientRectangle,
                        Color.FromArgb(16, 38, 41), Color.FromArgb(16, 24, 31), 30f))
                    g.FillRectangle(gradient, ClientRectangle);
            } else g.Clear(BackColor);
            using (var pen = new Pen(Ink.Line, Ink.LayoutScale))
                g.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
        }
    }

    public sealed class ModelComparisonTable : System.Windows.Forms.Panel {
        private sealed class Column : System.Windows.Forms.Panel {
            internal readonly string Family;
            internal readonly System.Windows.Forms.Label Heading, Description;
            internal readonly Image Logo;
            internal Rectangle LogoBounds;
            internal readonly ComboBox Selector = new ComboBox();
            internal readonly Button SelectButton = new Button();
            internal readonly System.Windows.Forms.Label[] Cells;
            internal bool Selected, Recommended, HasValues;
            internal float Pulse;
            private readonly float scale;
            private readonly bool rtl;

            internal Column(string family, string description, Image image, string[] rows, float scale, bool rtl,
                Font headingFont, Font detailFont, Font valueFont) {
                Family = family;
                this.scale = scale;
                this.rtl = rtl;
                DoubleBuffered = true;
                SetStyle(ControlStyles.ResizeRedraw, true);
                AccessibleName = family;
                AccessibleRole = AccessibleRole.Grouping;
                TabStop = false;
                BackColor = Ink.Canvas;
                Heading = CreateLabel(family, headingFont, Ink.Text, rtl);
                Description = CreateLabel(description, detailFont, Ink.Muted, rtl);
                Logo = image;
                Selector.Font = valueFont;
                Selector.DropDownStyle = ComboBoxStyle.DropDownList;
                Selector.IntegralHeight = false;
                Selector.MaxDropDownItems = 12;
                Selector.AccessibleName = family;
                Selector.AccessibleDescription = description;
                Selector.RightToLeft = rtl ? RightToLeft.Yes : RightToLeft.No;
                SelectButton.Font = valueFont;
                SelectButton.RightToLeft = Selector.RightToLeft;
                SelectButton.WrapText = true;
                Selector.TabIndex = 0;
                SelectButton.TabIndex = 1;
                Cells = new System.Windows.Forms.Label[rows.Length];
                for (int row = 0; row < rows.Length; row++) {
                    var cell = CreateLabel("", valueFont, Ink.Text, rtl);
                    cell.AccessibleRole = AccessibleRole.Cell;
                    Cells[row] = cell;
                }
                Controls.Add(Heading);
                Controls.Add(Description);
                Controls.Add(Selector);
                Controls.Add(SelectButton);
                Controls.AddRange(Cells);
            }

            protected override void OnPaintBackground(PaintEventArgs e) {
                Graphics g = e.Graphics;
                g.Clear(Ink.Canvas);
                int stroke = Math.Max(1, (int)Math.Round(scale));
                Rectangle frame = Rectangle.Inflate(ClientRectangle, -stroke, -stroke);
                if (frame.Width <= 0 || frame.Height <= 0) return;
                Color background = Selected ? Ink.Raised : Ink.Surface;
                Color border = Selected ? Ink.Cyan : Ink.Line;
                Color accent = Recommended && !Selected ? Ink.Yellow : Ink.Cyan;
                using (var fill = new SolidBrush(background)) g.FillRectangle(fill, frame);
                using (var line = new Pen(border, stroke)) g.DrawRectangle(line, frame);
                if (Logo != null && LogoBounds.Width > 0) {
                    float ratio = Math.Min((float)LogoBounds.Width / Logo.Width, (float)LogoBounds.Height / Logo.Height);
                    float logoWidth = Logo.Width * ratio;
                    float left = rtl ? LogoBounds.Right - logoWidth : LogoBounds.Left;
                    var target = new RectangleF(left, LogoBounds.Y + (LogoBounds.Height - Logo.Height * ratio) / 2f,
                        logoWidth, Logo.Height * ratio);
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.DrawImage(Logo, target);
                }
                if (Selected || Recommended || Pulse > 0) {
                    int alpha = Math.Min(255, (Selected ? 240 : Recommended ? 172 : 0) + (int)(Pulse * 200));
                    using (var light = new SolidBrush(Color.FromArgb(alpha, accent)))
                        g.FillRectangle(light, frame.Left, frame.Top, frame.Width, 2 * stroke);
                }
                using (var line = new Pen(Ink.Line, stroke)) {
                    foreach (var cell in Cells)
                        if (cell.Top > 4 * stroke)
                            g.DrawLine(line, frame.Left + stroke, cell.Top - 3 * stroke, frame.Right - stroke, cell.Top - 3 * stroke);
                }
            }

            protected override void Dispose(bool disposing) {
                if (disposing && Logo != null) Logo.Dispose();
                base.Dispose(disposing);
            }
        }

        private sealed class Geometry {
            internal int LabelWidth, ViewWidth, ContentWidth, ColumnWidth, Gap, Inset, LogoHeight;
            internal int LogoTop, HeadingTop, HeadingHeight, DescriptionTop, DescriptionHeight, SelectorTop, SelectorHeight;
            internal int ButtonTop, ButtonHeight, BodyHeight, FullHeight;
            internal int[] RowTop, RowHeight;
        }

        private readonly System.Windows.Forms.Panel viewport = new System.Windows.Forms.Panel { AutoScroll = true, TabStop = false };
        private readonly System.Windows.Forms.Panel strip = new System.Windows.Forms.Panel { TabStop = false };
        private Column[] columns = new Column[0];
        private System.Windows.Forms.Label[] rowHeaders = new System.Windows.Forms.Label[0];
        private Font headingFont, detailFont, valueFont, rowFont;
        private string chooseText, selectedText;
        private bool rtl, settingVariant, haveHorizontalScroll, layingOut;
        private float scale = 1f;
        private int layoutWidth = -1;
        private Geometry geometry;
        private readonly Stopwatch pulseClock = new Stopwatch();
        private AnimationClock animation;
        private Column pulsing;
        private const double PulseDuration = 180;

        [DllImport("user32.dll")] private static extern bool SystemParametersInfo(uint action, uint parameter, out int value, uint flags);
        public event EventHandler VariantChanged;
        public event EventHandler ChoiceMade;
        public int EventColumn { get; private set; }
        public int ContentHeight { get { return MeasureHeight(Width); } }
        public int ColumnCount { get { return columns.Length; } }
        public int RowCount { get { return rowHeaders.Length; } }

        public ModelComparisonTable() {
            DoubleBuffered = true;
            BackColor = Ink.Canvas;
            AccessibleRole = AccessibleRole.Table;
            RightToLeft = RightToLeft.No;
            ViewportDefaults();
            EventColumn = -1;
        }

        private void ViewportDefaults() {
            viewport.RightToLeft = RightToLeft.No;
            strip.RightToLeft = RightToLeft.No;
            viewport.BackColor = strip.BackColor = Ink.Canvas;
            viewport.Controls.Add(strip);
            viewport.Scroll += delegate { CloseDropDowns(); };
            Controls.Add(viewport);
        }

        public void Initialize(string[] families, string[] descriptions, string[] logoPaths, string[] rowLabels,
            string use, string selected, int dpi, bool rightToLeft) {
            if (families == null || families.Length == 0 || descriptions == null || descriptions.Length != families.Length ||
                logoPaths == null || logoPaths.Length != families.Length || rowLabels == null || rowLabels.Length == 0)
                throw new ArgumentException("Model comparison requires a description and logo slot for each family and at least one row.");
            SuspendLayout();
            try {
                StopPulse();
                foreach (var column in columns) column.Dispose();
                foreach (var header in rowHeaders) header.Dispose();
                DisposeFonts();
                scale = dpi / 96f;
                rtl = rightToLeft;
                chooseText = use;
                selectedText = selected;
                headingFont = new Font("Segoe UI Semibold", 14f * scale, FontStyle.Regular, GraphicsUnit.Pixel);
                detailFont = new Font("Segoe UI", 12f * scale, FontStyle.Regular, GraphicsUnit.Pixel);
                valueFont = new Font("Segoe UI", 12.5f * scale, FontStyle.Regular, GraphicsUnit.Pixel);
                rowFont = new Font("Segoe UI Semibold", 12f * scale, FontStyle.Regular, GraphicsUnit.Pixel);
                columns = new Column[families.Length];
                rowHeaders = new System.Windows.Forms.Label[rowLabels.Length];
                for (int i = 0; i < columns.Length; i++) {
                    int columnIndex = i;
                    var column = new Column(families[i], descriptions[i], LoadLogo(logoPaths[i]), rowLabels,
                        scale, rtl, headingFont, detailFont, valueFont);
                    column.Name = "model-family-" + i;
                    column.Selector.Name = "model-variant-" + i;
                    column.SelectButton.Name = "model-use-" + i;
                    column.SelectButton.Text = chooseText;
                    column.SelectButton.AccessibleName = chooseText + " · " + column.Family;
                    column.TabIndex = i;
                    column.Selector.SelectedIndexChanged += delegate {
                        if (settingVariant) return;
                        PulseColumn(column);
                        EventColumn = columnIndex;
                        if (VariantChanged != null) VariantChanged(this, EventArgs.Empty);
                    };
                    column.SelectButton.Click += delegate { Choose(columnIndex); };
                    columns[i] = column;
                    strip.Controls.Add(column);
                }
                for (int row = 0; row < rowHeaders.Length; row++) {
                    var header = CreateLabel(rowLabels[row], rowFont, Ink.Muted, rtl);
                    header.Name = "model-metric-" + row;
                    header.AccessibleRole = AccessibleRole.RowHeader;
                    rowHeaders[row] = header;
                    Controls.Add(header);
                }
                geometry = null;
                haveHorizontalScroll = false;
                EventColumn = -1;
            } finally { ResumeLayout(false); }
            LayoutTable();
        }

        private static System.Windows.Forms.Label CreateLabel(string text, Font font, Color color, bool rtl) {
            return new System.Windows.Forms.Label {
                Text = text, AutoSize = false, UseMnemonic = false, Font = font, ForeColor = color,
                BackColor = Color.Transparent, TextAlign = rtl ? ContentAlignment.TopRight : ContentAlignment.TopLeft,
                RightToLeft = rtl ? RightToLeft.Yes : RightToLeft.No
            };
        }

        private static Image LoadLogo(string file) {
            if (String.IsNullOrEmpty(file)) return null;
            try { using (var image = Image.FromFile(file)) return new Bitmap(image); }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
            catch (ArgumentException) { return null; }
            catch (ExternalException) { return null; }
        }

        public void SetVariants(int column, string[] items, int selectedIndex) {
            ComboBox selector = columns[column].Selector;
            settingVariant = true;
            selector.BeginUpdate();
            try {
                selector.Items.Clear();
                selector.Items.AddRange(items);
                selector.SelectedIndex = selectedIndex;
                selector.Enabled = items.Length > 0;
                columns[column].SelectButton.Enabled = selector.Enabled;
                FitDropDown(selector);
            } finally {
                selector.EndUpdate();
                settingVariant = false;
            }
        }

        public void SetColumn(int columnIndex, string[] cellValues, bool selected, bool recommended) {
            Column column = columns[columnIndex];
            if (cellValues == null || cellValues.Length != rowHeaders.Length)
                throw new ArgumentException("An installer model column needs a value for each row.");
            bool valuesChanged = false;
            for (int row = 0; row < rowHeaders.Length; row++) {
                var cell = column.Cells[row];
                if (cell.Text == cellValues[row]) continue;
                cell.Text = cellValues[row];
                cell.AccessibleName = column.Family + " · " + rowHeaders[row].Text + " · " + cell.Text;
                valuesChanged = true;
            }
            bool selectedChanged = column.Selected != selected;
            column.Selected = selected;
            column.Recommended = recommended;
            column.SelectButton.PreviewRole = selected ? "primary" : null;
            column.SelectButton.Text = selected ? selectedText : chooseText;
            column.SelectButton.AccessibleName = column.SelectButton.Text + " · " + column.Family;
            column.SelectButton.Invalidate();
            if (valuesChanged) {
                geometry = null;
                LayoutTable();
            }
            if (selectedChanged && selected && column.HasValues) PulseColumn(column);
            column.HasValues = true;
            column.Invalidate();
        }

        public string GetCellText(int column, int row) { return columns[column].Cells[row].Text; }
        public ComboBox GetSelector(int column) { return columns[column].Selector; }
        public int GetVariant(int column) { return GetSelector(column).SelectedIndex; }
        public void SelectVariant(int column, int variant) { GetSelector(column).SelectedIndex = variant; }

        public void Choose(int column) {
            if (GetVariant(column) < 0) return;
            EventColumn = column;
            if (ChoiceMade != null) ChoiceMade(this, EventArgs.Empty);
        }

        public void CloseDropDowns() {
            foreach (var column in columns)
                if (column.Selector.DroppedDown) column.Selector.DroppedDown = false;
        }

        public int MeasureHeight(int width) {
            return columns.Length == 0 ? 0 : Measure(width).FullHeight;
        }

        private int P(double value) { return (int)Math.Round(value * scale, MidpointRounding.AwayFromZero); }

        private static int MeasureText(string text, Font font, int width) {
            if (String.IsNullOrEmpty(text)) return 0;
            return TextRenderer.MeasureText(text, font, new Size(Math.Max(1, width), 10000),
                TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding).Height;
        }

        private static int MeasureLabel(System.Windows.Forms.Label label, int width) {
            return String.IsNullOrEmpty(label.Text) ? 0 : label.GetPreferredSize(new Size(Math.Max(1, width), 0)).Height;
        }

        private Geometry Measure(int width) {
            width = Math.Max(1, width);
            if (geometry != null && layoutWidth == width) return geometry;
            var measured = new Geometry();
            measured.LabelWidth = Math.Min(P(100), Math.Max(P(52), width / 4));
            measured.ViewWidth = Math.Max(1, width - measured.LabelWidth);
            measured.Gap = P(6);
            measured.Inset = P(8);
            int minimum = P(116);
            int preferred = (measured.ViewWidth - measured.Gap * (columns.Length - 1)) / columns.Length;
            measured.ColumnWidth = Math.Max(minimum, preferred);
            measured.ContentWidth = columns.Length * measured.ColumnWidth + measured.Gap * (columns.Length - 1);
            int textWidth = measured.ColumnWidth - 2 * measured.Inset;
            measured.LogoHeight = P(23);
            measured.LogoTop = P(8);
            measured.HeadingTop = measured.LogoTop + measured.LogoHeight + P(3);
            measured.HeadingHeight = P(17);
            measured.DescriptionHeight = P(28);
            measured.ButtonHeight = P(26);
            foreach (var column in columns) {
                measured.HeadingHeight = Math.Max(measured.HeadingHeight,
                    MeasureLabel(column.Heading, textWidth) + P(2));
                measured.DescriptionHeight = Math.Max(measured.DescriptionHeight,
                    MeasureLabel(column.Description, textWidth) + P(3));
                // Long UI languages need the full button label rather than a clipped caption.
                measured.ButtonHeight = Math.Max(measured.ButtonHeight,
                    Math.Max(MeasureText(chooseText, valueFont, textWidth - P(18)),
                        MeasureText(selectedText, valueFont, textWidth - P(18))) + P(8));
            }
            measured.DescriptionTop = measured.HeadingTop + measured.HeadingHeight + P(3);
            measured.SelectorTop = measured.DescriptionTop + measured.DescriptionHeight + P(3);
            measured.SelectorHeight = P(27);
            measured.ButtonTop = measured.SelectorTop + measured.SelectorHeight + P(4);
            measured.RowTop = new int[rowHeaders.Length];
            measured.RowHeight = new int[rowHeaders.Length];
            int top = measured.ButtonTop + measured.ButtonHeight + P(10);
            for (int row = 0; row < rowHeaders.Length; row++) {
                int height = Math.Max(P(25), MeasureLabel(rowHeaders[row], measured.LabelWidth - P(12)) + P(7));
                foreach (var column in columns)
                    height = Math.Max(height, MeasureLabel(column.Cells[row], textWidth) + P(7));
                measured.RowTop[row] = top;
                measured.RowHeight[row] = height;
                top += height;
            }
            measured.BodyHeight = top + P(5);
            measured.FullHeight = measured.BodyHeight + (measured.ContentWidth > measured.ViewWidth
                ? Math.Max(SystemInformation.HorizontalScrollBarHeight, P(17)) + P(2)
                : 0);
            geometry = measured;
            layoutWidth = width;
            return measured;
        }

        private void FitDropDown(ComboBox selector) {
            int width = selector.Width;
            foreach (object item in selector.Items)
                width = Math.Max(width, TextRenderer.MeasureText(selector.GetItemText(item), selector.Font).Width + P(32));
            selector.DropDownWidth = width;
        }

        private void LayoutTable() {
            if (layingOut || columns.Length == 0) return;
            layingOut = true;
            viewport.SuspendLayout();
            strip.SuspendLayout();
            try {
                Geometry layout = Measure(ClientSize.Width);
                int viewLeft = rtl ? 0 : layout.LabelWidth;
                int labelLeft = rtl ? layout.ViewWidth + P(7) : 0;
                int previousScroll = -viewport.AutoScrollPosition.X;
                bool horizontal = layout.ContentWidth > layout.ViewWidth;
                viewport.SetBounds(viewLeft, 0, layout.ViewWidth, layout.FullHeight);
                viewport.AutoScrollMinSize = new Size(layout.ContentWidth, 0);
                int scroll = Math.Max(0, Math.Min(layout.ContentWidth - layout.ViewWidth,
                    rtl && !haveHorizontalScroll ? layout.ContentWidth - layout.ViewWidth : previousScroll));
                viewport.AutoScrollPosition = new Point(scroll, 0);
                strip.SetBounds(viewport.AutoScrollPosition.X, 0, layout.ContentWidth, layout.BodyHeight);
                haveHorizontalScroll = horizontal;
                int width = layout.ColumnWidth - layout.Inset * 2;
                for (int i = 0; i < columns.Length; i++) {
                    Column column = columns[i];
                    int index = rtl ? columns.Length - i - 1 : i;
                    column.SetBounds(index * (layout.ColumnWidth + layout.Gap), 0, layout.ColumnWidth, layout.BodyHeight);
                    int logoWidth = Math.Min(width, P(106));
                    int logoLeft = rtl ? layout.ColumnWidth - layout.Inset - logoWidth : layout.Inset;
                    column.LogoBounds = new Rectangle(logoLeft, layout.LogoTop, logoWidth, layout.LogoHeight);
                    column.Heading.SetBounds(layout.Inset, layout.HeadingTop, width, layout.HeadingHeight);
                    column.Description.SetBounds(layout.Inset, layout.DescriptionTop, width, layout.DescriptionHeight);
                    column.Selector.SetBounds(layout.Inset, layout.SelectorTop, width, layout.SelectorHeight);
                    FitDropDown(column.Selector);
                    column.SelectButton.SetBounds(layout.Inset, layout.ButtonTop, width, layout.ButtonHeight);
                    for (int row = 0; row < rowHeaders.Length; row++)
                        column.Cells[row].SetBounds(layout.Inset, layout.RowTop[row], width, layout.RowHeight[row] - P(5));
                    column.Invalidate();
                }
                for (int row = 0; row < rowHeaders.Length; row++)
                    rowHeaders[row].SetBounds(labelLeft, layout.RowTop[row], Math.Max(1, layout.LabelWidth - P(12)), layout.RowHeight[row] - P(5));
            } finally {
                strip.ResumeLayout(false);
                viewport.ResumeLayout(true);
                layingOut = false;
            }
        }

        protected override void OnSizeChanged(EventArgs e) {
            base.OnSizeChanged(e);
            LayoutTable();
        }

        private void PulseColumn(Column column) {
            int animations;
            if (!IsHandleCreated || !Visible || SystemInformation.HighContrast ||
                !SystemParametersInfo(0x1042, 0, out animations, 0) || animations == 0) return;
            StopPulse();
            if (animation == null) {
                animation = new AnimationClock(this);
                animation.Tick += AnimatePulse;
            }
            pulsing = column;
            pulsing.Pulse = 1;
            pulseClock.Restart();
            pulsing.Invalidate();
            animation.Start();
        }

        private void AnimatePulse(object sender, EventArgs ignored) {
            double progress = pulseClock.Elapsed.TotalMilliseconds / PulseDuration;
            if (progress >= 1 || !Visible) { StopPulse(); return; }
            pulsing.Pulse = (float)Math.Pow(1 - progress, 2);
            pulsing.Invalidate();
        }

        private void StopPulse() {
            if (animation != null) animation.Stop();
            pulseClock.Reset();
            if (pulsing == null) return;
            pulsing.Pulse = 0;
            pulsing.Invalidate();
            pulsing = null;
        }

        protected override void OnVisibleChanged(EventArgs e) {
            base.OnVisibleChanged(e);
            if (!Visible) StopPulse();
        }

        private void DisposeFonts() {
            foreach (var font in new[] { headingFont, detailFont, valueFont, rowFont })
                if (font != null) font.Dispose();
        }

        protected override void Dispose(bool disposing) {
            if (disposing && animation != null) animation.Dispose();
            base.Dispose(disposing);
            if (disposing) DisposeFonts();
        }
    }
}
