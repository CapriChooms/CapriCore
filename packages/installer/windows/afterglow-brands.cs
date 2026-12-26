// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Windows.Forms;

namespace Capri.Setup.Cyberpunk {
    // One small, local sheet for the whole wizard. Never open files in a paint handler.
    public static class ModelBrands {
        private const int Tile = 64;
        private const int Columns = 7;
        private static readonly string[] Names = {
            "qwen", "mistral", "gemma", "liquid", "huggingface", "capricore", "openai",
            "claude", "gemini", "deepseek", "openrouter", "proxyapi", "airub", "lemonade"
        };
        private static Bitmap sheet;
        public static void Load(string root) {
            if (sheet != null) return;
            string file = Path.Combine(root, "afterglow", "model-brands.png");
            if (!File.Exists(file)) return;
            try {
                using (var stream = File.OpenRead(file))
                using (var image = Image.FromStream(stream)) {
                    if (image.Width == Columns * Tile && image.Height == 2 * Tile)
                        sheet = new Bitmap(image);
                }
            } catch (IOException) {
                // All entries also have a visible text label if the image is unavailable.
            } catch (ArgumentException) {
                // Invalid image.
            } catch (UnauthorizedAccessException) { }
        }
        internal static bool Available(string name) { return sheet != null && Array.IndexOf(Names, name) >= 0; }
        internal static bool Draw(Graphics g, string name, int x, int y, int size) {
            int index = Array.IndexOf(Names, name);
            if (sheet == null || index < 0 || size <= 0) return false;
            var state = g.Save();
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            g.DrawImage(sheet, new Rectangle(x, y, size, size),
                new Rectangle(index % Columns * Tile, index / Columns * Tile, Tile, Tile), GraphicsUnit.Pixel);
            g.Restore(state);
            return true;
        }
    }

    // Informational only: the API profile is picked after setup. These are alternatives,
    // not simultaneous destinations. Keep in sync with renderer/inference-panel.mjs.
    public sealed class ApiDiagram : Control {
        private static readonly string[] Providers = {
            "OpenAI", "Claude", "Google Gemini", "DeepSeek", "OpenRouter",
            "Hugging Face", "ProxyAPI", "airub", "Lemonade", "URL"
        };
        private static readonly string[] Icons = {
            "openai", "claude", "gemini", "deepseek", "openrouter",
            "huggingface", "proxyapi", "airub", "lemonade", ""
        };
        private static readonly Dictionary<string, string> Captions = new Dictionary<string, string> {
            {"en","Request|Reply"}, {"ru","Запрос|Ответ"}, {"de","Anfrage|Antwort"},
            {"fr","Requête|Réponse"}, {"es","Solicitud|Respuesta"}, {"it","Richiesta|Risposta"},
            {"pt","Pedido|Resposta"}, {"pt-BR","Solicitação|Resposta"}, {"nl","Verzoek|Antwoord"},
            {"pl","Zapytanie|Odpowiedź"}, {"uk","Запит|Відповідь"}, {"cs","Dotaz|Odpověď"},
            {"sk","Dopyt|Odpoveď"}, {"bg","Заявка|Отговор"}, {"hr","Upit|Odgovor"},
            {"sr","Упит|Одговор"}, {"sl","Poizvedba|Odgovor"}, {"ro","Cerere|Răspuns"},
            {"hu","Kérés|Válasz"}, {"el","Αίτημα|Απάντηση"}, {"da","Anmodning|Svar"},
            {"no","Forespørsel|Svar"}, {"sv","Fråga|Svar"}, {"fi","Pyyntö|Vastaus"},
            {"et","Päring|Vastus"}, {"lv","Pieprasījums|Atbilde"}, {"lt","Užklausa|Atsakymas"},
            {"is","Beiðni|Svar"}, {"ca","Petició|Resposta"}, {"ar","طلب|رد"},
            {"he","בקשה|תשובה"}, {"fa","درخواست|پاسخ"}, {"ur","درخواست|جواب"},
            {"hi","अनुरोध|उत्तर"}, {"bn","অনুরোধ|উত্তর"}, {"ta","கோரிக்கை|பதில்"},
            {"te","అభ్యర్థన|సమాధానం"}, {"mr","विनंती|उत्तर"}, {"gu","વિનંતી|જવાબ"},
            {"pa","ਬੇਨਤੀ|ਜਵਾਬ"}, {"zh","请求|回复"}, {"ja","リクエスト|応答"},
            {"ko","요청|응답"}, {"vi","Yêu cầu|Trả lời"}, {"th","คำขอ|คำตอบ"},
            {"id","Permintaan|Balasan"}, {"ms","Permintaan|Balasan"}, {"tl","Hiling|Tugon"},
            {"tr","İstek|Yanıt"}, {"sw","Ombi|Jibu"}, {"af","Versoek|Antwoord"}
        };
        private string language;
        private string[] labels;
        public string Language {
            get { return language; }
            set {
                language = value;
                string line;
                if (!Captions.TryGetValue(value ?? "", out line)) line = Captions["en"];
                labels = line.Split('|');
                AccessibleName = "CapriCore → API (" + labels[0] + ") · API → CapriCore (" + labels[1] + ")";
                Invalidate();
            }
        }
        public ApiDiagram() {
            DoubleBuffered = true;
            ResizeRedraw = true;
            TabStop = false;
            AccessibleRole = AccessibleRole.Graphic;
            AccessibleDescription = String.Join(", ", Providers);
            Language = "en";
        }
        private static int D(int n) { return (int)Math.Round(n * Ink.LayoutScale); }
        private static bool Narrow(int width) { return width < D(484); }
        public int GetHeight(int width) { return D(Narrow(width) ? 246 : 166); }

        private const TextFormatFlags Center = TextFormatFlags.HorizontalCenter | TextFormatFlags.SingleLine |
            TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;

        private static void Arrow(Graphics g, Color color, int start, int end, int y) {
            int dx = (end > start ? 1 : -1) * D(6);
            using (var pen = new Pen(color, 1.4f * Ink.LayoutScale)) {
                g.DrawLine(pen, start, y, end, y);
                g.DrawLines(pen, new Point[] { new Point(end - dx, y - D(4)), new Point(end, y), new Point(end - dx, y + D(4)) });
            }
        }

        protected override void OnPaint(PaintEventArgs e) {
            if (Width < D(250) || Height < D(146)) return;
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            bool high = SystemInformation.HighContrast;
            g.Clear(high ? SystemColors.Window : Ink.Canvas);
            Color text = high ? SystemColors.WindowText : Ink.Text;
            Color border = high ? text : Ink.Line;
            Color request = high ? text : Ink.Cyan, reply = high ? text : Ink.Green;
            bool compact = Narrow(Width);
            int header = compact ? D(80) : 0;
            int edge = compact ? Width - D(73) : Math.Min(Width - D(273), Width * 42 / 100);
            int client = D(compact ? 90 : 98);
            int center = (compact ? header : Height) / 2;
            int gridX = compact ? 0 : edge;
            int gridWidth = Width - gridX;
            int row = (Height - header - D(6)) / 5;
            using (var normal = new Font("Segoe UI", 13 * Ink.LayoutScale, FontStyle.Regular, GraphicsUnit.Pixel))
            using (var strong = new Font("Segoe UI", 13 * Ink.LayoutScale, FontStyle.Bold, GraphicsUnit.Pixel))
            using (var line = new Pen(border, Ink.LayoutScale)) {
                int logo = D(compact ? 32 : 46);
                ModelBrands.Draw(g, "capricore", (client - logo) / 2, center - logo / 2 - D(11), logo);
                TextRenderer.DrawText(g, "CapriCore", strong,
                    new Rectangle(0, center + logo / 2 - D(10), client, D(22)), text, Center);
                int start = client, end = edge - D(10);
                int offset = D(compact ? 9 : 20);
                Arrow(g, request, start, end, center - offset);
                Arrow(g, reply, end, start, center + offset);
                TextRenderer.DrawText(g, labels[0], normal, new Rectangle(start, center - offset - D(25), end - start, D(22)), request, Center);
                TextRenderer.DrawText(g, labels[1], normal, new Rectangle(start, center + offset + D(3), end - start, D(22)), reply, Center);
                int apiX = compact ? edge + D(9) : (start + end - D(48)) / 2;
                var api = new Rectangle(apiX, center - D(12), D(48), D(24));
                using (var fill = new SolidBrush(high ? SystemColors.Window : Ink.Raised)) g.FillRectangle(fill, api);
                g.DrawRectangle(line, api);
                TextRenderer.DrawText(g, "API", strong, api, text, Center);
                if (compact) g.DrawLine(line, apiX + api.Width / 2, api.Bottom, apiX + api.Width / 2, header);

                var panel = new Rectangle(gridX, header, gridWidth - 1, Height - header - 1);
                using (var fill = new SolidBrush(high ? SystemColors.Window : Ink.Surface)) g.FillRectangle(fill, panel);
                g.DrawRectangle(line, panel);
                int mid = gridX + gridWidth / 2;
                g.DrawLine(line, mid, header + D(10), mid, Height - D(10));
                for (int i = 0; i < Providers.Length; i++) {
                    int x = (i < 5 ? gridX : mid) + D(9);
                    int y = header + D(3) + i % 5 * row;
                    int icon = D(22);
                    if (Icons[i] == "") {
                        TextRenderer.DrawText(g, "+", strong, new Rectangle(x, y, icon, row), request, Center);
                    } else {
                        ModelBrands.Draw(g, Icons[i], x, y + (row - icon) / 2, icon);
                    }
                    TextRenderer.DrawText(g, Providers[i], normal, new Rectangle(x + icon + D(6), y,
                        gridWidth / 2 - D(41), row), text, Center & ~TextFormatFlags.HorizontalCenter);
                }
            }
        }
    }
}
