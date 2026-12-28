// Prints on the printers installed in Windows, for PDF Kalam.
//
// Talks to each printer's own driver, so paper sizes, trays and its settings sheet are the ones
// the printer really has, and draws the pages with PDFium (pdfium.dll, next to this program).
//
//   PDF_KALAM-impresion list          the printers
//   PDF_KALAM-impresion describe      papers, trays and abilities of one
//   PDF_KALAM-impresion properties    opens the settings sheet of its driver
//   PDF_KALAM-impresion print         prints pages of a PDF
//   PDF_KALAM-impresion draw          draws one sheet to a .ppm picture, for the tests
//
// The request is one line of JSON on standard input; for print and draw the PDF follows it, as
// `length` bytes, and a further "c" cancels the job. Answers are lines of JSON. Lengths are in
// hundredths of a millimetre, from the top left corner of the sheet as it is read. `devmode` is
// the driver's own settings, in base64, which only the driver understands in full.
//
// Written in C# 5, so the compiler that comes with Windows builds it too: see scripts/printer.mjs.
using System;
using System.Collections;
using System.Collections.Generic;
using System.ComponentModel;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

[assembly: AssemblyTitle("PDF Kalam: impresión")]
[assembly: AssemblyProduct("PDF Kalam")]
[assembly: AssemblyCompany("Grupo Kalam")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: TargetFramework(".NETFramework,Version=v4.7.2", FrameworkDisplayName = ".NET Framework 4.7.2")]

sealed class Refusal : Exception
{
    public readonly string Code;
    public Refusal(string code, string message) : base(message) { Code = code; }
}

static class Program
{
    static readonly Stream Output = Console.OpenStandardOutput();
    static readonly Stream Input = Console.OpenStandardInput();
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

    // The settings sheet of a driver needs a single-threaded apartment.
    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            string command = args.Length == 1 ? args[0] : "";
            if (command == "list") Say(Printers.List());
            else if (command == "describe") Say(Printers.Describe(Request()));
            else if (command == "properties") Say(Printers.Properties(Request()));
            else if (command == "print") Job.Print(Request());
            else if (command == "draw") Job.Draw(Request());
            else throw new Refusal("usage", "list | describe | properties | print | draw");
            return 0;
        }
        catch (Exception error)
        {
            Refusal refusal = error as Refusal;
            Win32Exception system = error as Win32Exception;
            Say(new Dictionary<string, object> { { "error", new Dictionary<string, object> {
                { "code", refusal != null ? refusal.Code : system != null ? CodeOf(system.NativeErrorCode) : "failed" },
                { "message", error.Message + (system != null ? " (" + system.NativeErrorCode + ")" : "") } } } });
            return 1;
        }
    }

    static string CodeOf(int error)
    {
        if (error == 1223) return "cancelled"; // ERROR_CANCELLED: a "save as" of a virtual printer
        if (error == 5) return "denied";
        if (error == 1801) return "not-found"; // ERROR_INVALID_PRINTER_NAME
        if (error == 1722 || error == 1722 + 1) return "offline"; // the print server does not answer
        return "failed";
    }

    public static void Say(object answer)
    {
        byte[] bytes = new UTF8Encoding(false).GetBytes(Json.Serialize(answer) + "\n");
        try
        {
            Output.Write(bytes, 0, bytes.Length);
            Output.Flush();
        }
        catch (IOException) { } // PDF Kalam was closed; the job goes on without it.
    }

    static Request Request()
    {
        List<byte> line = new List<byte>();
        for (int b = Input.ReadByte(); b != -1 && b != '\n'; b = Input.ReadByte()) line.Add((byte)b);
        return new Request((Dictionary<string, object>)Json.DeserializeObject(Encoding.UTF8.GetString(line.ToArray())));
    }

    public static byte[] ReadBytes(int length)
    {
        byte[] bytes = new byte[length];
        for (int done = 0; done < length; )
        {
            int read = Input.Read(bytes, done, length - done);
            if (read == 0) throw new Refusal("failed", "The PDF did not arrive whole.");
            done += read;
        }
        return bytes;
    }

    /// <summary>Runs `cancel` when a "c" arrives. The input ending means nothing.</summary>
    public static void OnCancel(Action cancel)
    {
        Thread thread = new Thread(delegate()
        {
            for (int b = Input.ReadByte(); b != -1; b = Input.ReadByte()) if (b == 'c') cancel();
        });
        thread.IsBackground = true;
        thread.Start();
    }
}

/// <summary>A JSON object, read with the type each value should have.</summary>
sealed class Request
{
    readonly Dictionary<string, object> values;
    public Request(Dictionary<string, object> values) { this.values = values; }
    public bool Has(string name) { return values.ContainsKey(name) && values[name] != null; }
    public string Text(string name) { return Has(name) ? (string)values[name] : null; }
    public bool Flag(string name) { return Has(name) && (bool)values[name]; }
    public int Int(string name, int otherwise)
    {
        return Has(name) ? Convert.ToInt32(values[name], CultureInfo.InvariantCulture) : otherwise;
    }
    public double[] Numbers(string name)
    {
        object[] list = (object[])values[name];
        double[] numbers = new double[list.Length];
        for (int i = 0; i < list.Length; i++) numbers[i] = Convert.ToDouble(list[i], CultureInfo.InvariantCulture);
        return numbers;
    }
    public List<Request> Items(string name)
    {
        List<Request> items = new List<Request>();
        foreach (object item in (IEnumerable)values[name]) items.Add(new Request((Dictionary<string, object>)item));
        return items;
    }
}

/// <summary>The settings of a print job, as Windows and the driver share them (DEVMODEW).</summary>
sealed class Settings
{
    public byte[] Bytes;
    public Settings(byte[] bytes)
    {
        // The public part reaches at least dmCollate, and the sizes it gives must hold.
        if (bytes.Length < 120) throw new Refusal("failed", "The printer's settings are not valid.");
        Bytes = bytes;
        if (Short(68) + Short(70) > bytes.Length) throw new Refusal("failed", "The printer's settings are not valid.");
    }
    int Short(int at) { return BitConverter.ToUInt16(Bytes, at); }
    int Fields { get { return BitConverter.ToInt32(Bytes, 72); } }

    // Where each public value is, and the bit that says it is in use.
    const int OrientationAt = 76, PaperAt = 78, LengthAt = 80, WidthAt = 82, ScaleAt = 84, CopiesAt = 86,
        BinAt = 88, ColorAt = 92, DuplexAt = 94, CollateAt = 100;
    const int OrientationBit = 1, PaperBit = 2, LengthBit = 4, WidthBit = 8, ScaleBit = 0x10, CopiesBit = 0x100,
        BinBit = 0x200, ColorBit = 0x800, DuplexBit = 0x1000, CollateBit = 0x8000, FormBit = 0x10000;

    int Get(int at, int bit, int otherwise) { return (Fields & bit) != 0 ? Short(at) : otherwise; }
    void Set(int at, int bit, int value)
    {
        BitConverter.GetBytes((ushort)value).CopyTo(Bytes, at);
        BitConverter.GetBytes(Fields | bit).CopyTo(Bytes, 72);
    }
    public bool Landscape { get { return Get(OrientationAt, OrientationBit, 1) == 2; } set { Set(OrientationAt, OrientationBit, value ? 2 : 1); } }
    public int Paper
    {
        get { return Get(PaperAt, PaperBit, 0); }
        set
        {
            Set(PaperAt, PaperBit, value);
            // A size or a form name of its own would win over the paper chosen.
            BitConverter.GetBytes(Fields & ~(LengthBit | WidthBit | FormBit)).CopyTo(Bytes, 72);
        }
    }
    public int Bin { get { return Get(BinAt, BinBit, 0); } set { Set(BinAt, BinBit, value); } }
    public int Copies { get { return Get(CopiesAt, CopiesBit, 1); } set { Set(CopiesAt, CopiesBit, value); } }
    public bool Collate { get { return Get(CollateAt, CollateBit, 0) == 1; } set { Set(CollateAt, CollateBit, value ? 1 : 0); } }
    public int Duplex { get { return Get(DuplexAt, DuplexBit, 1); } set { Set(DuplexAt, DuplexBit, value); } }
    public bool Color { get { return Get(ColorAt, ColorBit, 1) == 2; } set { Set(ColorAt, ColorBit, value ? 2 : 1); } }
    /// <summary>Takes the choices a request brings and leaves the rest as they were.</summary>
    public void Take(Request choices)
    {
        if (choices.Has("paper")) Paper = choices.Int("paper", 0);
        if (choices.Has("landscape")) Landscape = choices.Flag("landscape");
        if (choices.Has("bin")) Bin = choices.Int("bin", 0);
        if (choices.Has("copies")) Copies = choices.Int("copies", 1);
        if (choices.Has("collate")) Collate = choices.Flag("collate");
        if (choices.Has("duplex")) Duplex = choices.Int("duplex", 1);
        if (choices.Has("color")) Color = choices.Flag("color");
    }
    /// <summary>The driver must not scale what is already placed to scale.</summary>
    public void NoScale() { if ((Fields & ScaleBit) != 0) Set(ScaleAt, ScaleBit, 100); }

    public Dictionary<string, object> Public()
    {
        return new Dictionary<string, object> {
            { "devmode", Convert.ToBase64String(Bytes) }, { "paper", Paper }, { "bin", Bin }, { "landscape", Landscape },
            { "copies", Math.Max(1, Copies) }, { "collate", Collate }, { "duplex", Duplex }, { "color", Color } };
    }
    public Settings Copy() { return new Settings((byte[])Bytes.Clone()); }
}

static class Native
{
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool EnumPrintersW(int flags, string name, int level, IntPtr data, int size, out int needed, out int count);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool GetDefaultPrinterW(StringBuilder name, ref int size);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool OpenPrinterW(string name, out IntPtr printer, IntPtr defaults);
    [DllImport("winspool.drv")]
    public static extern bool ClosePrinter(IntPtr printer);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern int DocumentPropertiesW(IntPtr window, IntPtr printer, string name, byte[] output, byte[] input, int mode);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern int DeviceCapabilitiesW(string device, string port, short capability, byte[] output, byte[] settings);

    [DllImport("gdi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern IntPtr CreateDCW(string driver, string device, string port, byte[] settings);
    [DllImport("gdi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern IntPtr CreateICW(string driver, string device, string port, byte[] settings);
    [DllImport("gdi32.dll", SetLastError = true)]
    public static extern IntPtr ResetDCW(IntPtr dc, byte[] settings);
    [DllImport("gdi32.dll")]
    public static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")]
    public static extern int GetDeviceCaps(IntPtr dc, int index);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct DocInfo
    {
        public int Size;
        public string Name, Output, DataType;
        public int Type;
    }
    [DllImport("gdi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern int StartDocW(IntPtr dc, ref DocInfo info);
    [DllImport("gdi32.dll", SetLastError = true)]
    public static extern int StartPage(IntPtr dc);
    [DllImport("gdi32.dll", SetLastError = true)]
    public static extern int EndPage(IntPtr dc);
    [DllImport("gdi32.dll", SetLastError = true)]
    public static extern int EndDoc(IntPtr dc);
    [DllImport("gdi32.dll", SetLastError = true)]
    public static extern int AbortDoc(IntPtr dc);
    [DllImport("gdi32.dll", SetLastError = true)]
    public static extern int StretchDIBits(IntPtr dc, int x, int y, int width, int height, int fromX, int fromY,
        int fromWidth, int fromHeight, IntPtr bits, int[] info, int usage, int operation);
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();
}

static class Printers
{
    const int A4 = 9;

    public static object List()
    {
        const int local = 2, connections = 4;
        int needed, count;
        List<string> names = new List<string>();
        Native.EnumPrintersW(local | connections, null, 4, IntPtr.Zero, 0, out needed, out count);
        if (needed > 0)
        {
            IntPtr data = Marshal.AllocHGlobal(needed);
            try
            {
                if (!Native.EnumPrintersW(local | connections, null, 4, data, needed, out needed, out count))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                // PRINTER_INFO_4: two pointers and a DWORD, padded to a pointer.
                for (int i = 0; i < count; i++)
                    names.Add(Marshal.PtrToStringUni(Marshal.ReadIntPtr(data, i * 3 * IntPtr.Size)));
            }
            finally { Marshal.FreeHGlobal(data); }
        }
        names.Sort(StringComparer.CurrentCultureIgnoreCase);
        int size = 0;
        Native.GetDefaultPrinterW(null, ref size);
        StringBuilder usual = new StringBuilder(Math.Max(1, size));
        if (size == 0 || !Native.GetDefaultPrinterW(usual, ref size)) usual.Clear();
        return new Dictionary<string, object> { { "printers", names }, { "usual", usual.ToString() } };
    }

    /// <summary>The settings after the driver has looked at them, or null if its sheet was cancelled.</summary>
    public static Settings Ask(string name, Settings settings, IntPtr window, bool prompt)
    {
        const int output = 2, promptMode = 4, input = 8;
        IntPtr printer;
        if (!Native.OpenPrinterW(name, out printer, IntPtr.Zero)) throw new Win32Exception(Marshal.GetLastWin32Error());
        try
        {
            int size = Native.DocumentPropertiesW(IntPtr.Zero, printer, name, null, null, 0);
            if (size <= 0) throw new Win32Exception(Marshal.GetLastWin32Error());
            // Some drivers write a little past the size they give.
            byte[] bytes = new byte[Math.Max(size, settings == null ? 0 : settings.Bytes.Length) + 1024];
            int answer = Native.DocumentPropertiesW(window, printer, name, bytes, settings == null ? null : settings.Bytes,
                output | (settings == null ? 0 : input) | (prompt ? promptMode : 0));
            if (answer < 0) throw new Win32Exception(Marshal.GetLastWin32Error());
            if (prompt && answer != 1) return null;
            Array.Resize(ref bytes, Math.Max(120, BitConverter.ToUInt16(bytes, 68) + BitConverter.ToUInt16(bytes, 70)));
            return new Settings(bytes);
        }
        finally { Native.ClosePrinter(printer); }
    }

    public static Settings Of(Request request)
    {
        string name = request.Text("printer"), saved = request.Text("devmode");
        if (saved == null) return Ask(name, null, IntPtr.Zero, false);
        return Ask(name, new Settings(Convert.FromBase64String(saved)), IntPtr.Zero, false);
    }

    static byte[] Many(string name, Settings settings, short capability, int each, out int count)
    {
        count = Native.DeviceCapabilitiesW(name, null, capability, null, settings.Bytes);
        if (count <= 0) { count = 0; return new byte[0]; }
        byte[] data = new byte[count * each + 1024];
        count = Math.Max(0, Math.Min(count, Native.DeviceCapabilitiesW(name, null, capability, data, settings.Bytes)));
        return data;
    }
    static string Name(byte[] data, int at, int characters)
    {
        string text = Encoding.Unicode.GetString(data, at, characters * 2);
        int end = text.IndexOf('\0');
        return (end < 0 ? text : text.Substring(0, end)).Trim();
    }

    public static object Describe(Request request)
    {
        const short papers = 2, paperSizes = 3, bins = 6, duplex = 7, binNames = 12, paperNames = 16, copies = 18,
            collate = 22, colour = 32;
        string name = request.Text("printer");
        Settings settings = Of(request);
        int count, sizes, names;
        byte[] ids = Many(name, settings, papers, 2, out count);
        byte[] extents = Many(name, settings, paperSizes, 8, out sizes);
        byte[] labels = Many(name, settings, paperNames, 128, out names);
        List<object> paperList = new List<object>();
        for (int i = 0; i < Math.Min(count, Math.Min(sizes, names)); i++)
        {
            int id = BitConverter.ToUInt16(ids, i * 2);
            // Tenths of a millimetre, always upright.
            int width = BitConverter.ToInt32(extents, i * 8) * 10, height = BitConverter.ToInt32(extents, i * 8 + 4) * 10;
            if (width <= 0 || height <= 0) continue;
            Dictionary<string, object> paper = new Dictionary<string, object> {
                { "id", id }, { "name", Name(labels, i * 128, 64) }, { "size", new int[] { width, height } } };
            if (id == settings.Paper || Common(width, height))
            {
                paper["margins"] = Margins(name, settings, id, false);
                paper["marginsLandscape"] = Margins(name, settings, id, true);
            }
            paperList.Add(paper);
        }
        byte[] binIds = Many(name, settings, bins, 2, out count);
        byte[] binLabels = Many(name, settings, binNames, 48, out names);
        List<object> binList = new List<object>();
        for (int i = 0; i < Math.Min(count, names); i++)
            binList.Add(new Dictionary<string, object> {
                { "id", (int)BitConverter.ToUInt16(binIds, i * 2) }, { "name", Name(binLabels, i * 48, 24) } });
        return new Dictionary<string, object> {
            { "papers", paperList }, { "bins", binList },
            { "duplex", Native.DeviceCapabilitiesW(name, null, duplex, null, settings.Bytes) == 1 },
            { "color", Native.DeviceCapabilitiesW(name, null, colour, null, settings.Bytes) == 1 },
            { "collate", Native.DeviceCapabilitiesW(name, null, collate, null, settings.Bytes) == 1 },
            { "copies", Math.Max(1, Native.DeviceCapabilitiesW(name, null, copies, null, settings.Bytes)) },
            { "settings", settings.Public() } };
    }

    /// <summary>A5 to A0, whose margins are asked for one by one; asking for every paper is slow.</summary>
    static bool Common(int width, int height)
    {
        for (double w = 84100, h = 118900; w > 14000; )
        {
            if (Math.Abs(width - w) < 200 && Math.Abs(height - h) < 200) return true;
            double half = Math.Floor(h / 200) * 100;
            h = w;
            w = half;
        }
        return false;
    }

    /// <summary>What the printer cannot reach: left, top, right, bottom. Null if it does not say.</summary>
    static int[] Margins(string name, Settings settings, int paper, bool landscape)
    {
        Settings one = settings.Copy();
        one.Paper = paper;
        one.Landscape = landscape;
        IntPtr dc = Native.CreateICW("WINSPOOL", name, null, one.Bytes);
        if (dc == IntPtr.Zero) return null;
        try
        {
            Sheet sheet = new Sheet(dc);
            return new int[] { sheet.Left(), sheet.Top(), sheet.Right(), sheet.Bottom() };
        }
        finally { Native.DeleteDC(dc); }
    }

    public static object Properties(Request request)
    {
        try { Native.SetProcessDPIAware(); } catch (EntryPointNotFoundException) { }
        Settings settings = Of(request);
        settings.Take(request);
        IntPtr window = new IntPtr(long.Parse(request.Text("window") ?? "0", CultureInfo.InvariantCulture));
        Settings chosen = Ask(request.Text("printer"), settings, window, true);
        if (chosen == null) return new Dictionary<string, object> { { "cancelled", true } };
        return new Dictionary<string, object> { { "settings", chosen.Public() } };
    }
}

/// <summary>A sheet in the dots of the printer. Drawing starts where the printer can reach.</summary>
sealed class Sheet
{
    public readonly int DpiX, DpiY, Width, Height, OffsetX, OffsetY, FullWidth, FullHeight;
    public Sheet(IntPtr dc)
    {
        Width = Native.GetDeviceCaps(dc, 8);
        Height = Native.GetDeviceCaps(dc, 10);
        DpiX = Native.GetDeviceCaps(dc, 88);
        DpiY = Native.GetDeviceCaps(dc, 90);
        FullWidth = Native.GetDeviceCaps(dc, 110);
        FullHeight = Native.GetDeviceCaps(dc, 111);
        OffsetX = Native.GetDeviceCaps(dc, 112);
        OffsetY = Native.GetDeviceCaps(dc, 113);
    }
    public Sheet(int width, int height, int dpi)
    {
        DpiX = DpiY = dpi;
        FullWidth = Width = Dots(width, dpi);
        FullHeight = Height = Dots(height, dpi);
    }
    static int Dots(double length, int dpi) { return (int)Math.Round(length * dpi / 2540.0); }
    static int Length(int dots, int dpi) { return dpi > 0 ? (int)Math.Round(Math.Max(0, dots) * 2540.0 / dpi) : 0; }
    public int Left() { return Length(OffsetX, DpiX); }
    public int Top() { return Length(OffsetY, DpiY); }
    public int Right() { return Length(FullWidth - OffsetX - Width, DpiX); }
    public int Bottom() { return Length(FullHeight - OffsetY - Height, DpiY); }

    public Box Place(double[] rectangle)
    {
        int left = Dots(rectangle[0], DpiX), top = Dots(rectangle[1], DpiY);
        return new Box {
            X = left - OffsetX, Y = top - OffsetY,
            Width = Math.Max(1, Dots(rectangle[0] + rectangle[2], DpiX) - left),
            Height = Math.Max(1, Dots(rectangle[1] + rectangle[3], DpiY) - top) };
    }
    /// <summary>Whether the sheet has the size it was meant to, give or take 3 mm.</summary>
    public bool Is(double[] size)
    {
        return Math.Abs(FullWidth * 2540.0 / DpiX - size[0]) < 300 && Math.Abs(FullHeight * 2540.0 / DpiY - size[1]) < 300;
    }
}

struct Box { public int X, Y, Width, Height; }

static class Job
{
    [DllImport("pdfium")] static extern void FPDF_InitLibrary();
    [DllImport("pdfium")] static extern IntPtr FPDF_LoadMemDocument64(IntPtr data, UIntPtr size, byte[] password);
    [DllImport("pdfium")] static extern IntPtr FPDF_LoadPage(IntPtr document, int index);
    [DllImport("pdfium")] static extern void FPDF_ClosePage(IntPtr page);
    [DllImport("pdfium")] static extern int FPDFPage_HasTransparency(IntPtr page);
    [DllImport("pdfium")] static extern int FPDF_RenderPage(IntPtr dc, IntPtr page, int x, int y, int width, int height, int rotate, int flags);
    [DllImport("pdfium")] static extern void FPDF_RenderPageBitmap(IntPtr bitmap, IntPtr page, int x, int y, int width, int height, int rotate, int flags);
    [DllImport("pdfium")] static extern IntPtr FPDFBitmap_CreateEx(int width, int height, int format, IntPtr data, int stride);
    [DllImport("pdfium")] static extern int FPDFBitmap_FillRect(IntPtr bitmap, int x, int y, int width, int height, uint color);
    [DllImport("pdfium")] static extern void FPDFBitmap_Destroy(IntPtr bitmap);

    const int Annotations = 1, Gray = 8, Printing = 0x800;
    static volatile bool cancelled;

    static IntPtr Load(Request request)
    {
        byte[] bytes = Program.ReadBytes(request.Int("length", 0));
        // PDFium reads from it until the program ends.
        IntPtr data = Marshal.AllocHGlobal(bytes.Length);
        Marshal.Copy(bytes, 0, data, bytes.Length);
        FPDF_InitLibrary();
        IntPtr document = FPDF_LoadMemDocument64(data, (UIntPtr)(uint)bytes.Length, null);
        if (document == IntPtr.Zero) throw new Refusal("pdf", "The PDF could not be read.");
        return document;
    }

    static int Flags(Request request)
    {
        return Printing | Annotations | (request.Flag("gray") ? Gray : 0);
    }

    delegate void Band(IntPtr bits, int left, int top, int width, int height);

    /// <summary>Draws the part of a page that falls on the sheet as pictures, band by band.</summary>
    static void DrawBands(IntPtr page, Box place, int sheetWidth, int sheetHeight, int flags, Band paint)
    {
        int left = Math.Max(0, place.X), right = Math.Min(sheetWidth, place.X + place.Width);
        int top = Math.Max(0, place.Y), bottom = Math.Min(sheetHeight, place.Y + place.Height);
        int width = right - left;
        if (width <= 0 || bottom <= top) return;
        int tall = Math.Max(1, Math.Min(bottom - top, 32000000 / (width * 4)));
        IntPtr bits = Marshal.AllocHGlobal(new IntPtr((long)width * 4 * tall));
        try
        {
            for (int y = top; y < bottom && !cancelled; y += tall)
            {
                int height = Math.Min(tall, bottom - y);
                IntPtr bitmap = FPDFBitmap_CreateEx(width, height, 3, bits, width * 4); // BGRx
                if (bitmap == IntPtr.Zero) throw new OutOfMemoryException();
                FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xFFFFFFFF);
                FPDF_RenderPageBitmap(bitmap, page, place.X - left, place.Y - y, place.Width, place.Height, 0, flags);
                FPDFBitmap_Destroy(bitmap);
                paint(bits, left, y, width, height);
            }
        }
        finally { Marshal.FreeHGlobal(bits); }
    }

    static void DrawAsPicture(IntPtr dc, Sheet sheet, IntPtr page, Box place, int flags, int dpi)
    {
        int step = Math.Max(1, (int)Math.Ceiling(Math.Max(sheet.DpiX, sheet.DpiY) / (double)dpi));
        Box small = new Box {
            X = (int)Math.Floor((double)place.X / step), Y = (int)Math.Floor((double)place.Y / step),
            Width = Math.Max(1, place.Width / step), Height = Math.Max(1, place.Height / step) };
        DrawBands(page, small, sheet.Width / step, sheet.Height / step, flags,
            delegate(IntPtr bits, int left, int top, int width, int height)
            {
                // BITMAPINFOHEADER: 32 bits a dot, the first row on top.
                int[] info = { 40, width, -height, 1 | 32 << 16, 0, 0, 0, 0, 0, 0 };
                const int copy = 0x00CC0020;
                if (Native.StretchDIBits(dc, left * step, top * step, width * step, height * step, 0, 0, width, height, bits, info, 0, copy) <= 0)
                    throw new Win32Exception(Marshal.GetLastWin32Error());
            });
    }

    public static void Print(Request request)
    {
        IntPtr document = Load(request);
        Program.OnCancel(delegate { cancelled = true; });
        string name = request.Text("printer");
        Settings settings = Printers.Of(request);
        settings.NoScale();
        settings.Take(request);
        List<Request> pages = request.Items("pages");
        int flags = Flags(request);
        // Finer than 600 dots per inch only makes the job heavier. A PDF may allow no more than 150.
        int dpi = request.Int("dpi", 600);
        bool otherPaper = false;

        Settings now = For(name, settings, pages[0]);
        IntPtr dc = Native.CreateDCW("WINSPOOL", name, null, now.Bytes);
        if (dc == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        bool started = false;
        try
        {
            Native.DocInfo info = new Native.DocInfo();
            info.Size = Marshal.SizeOf(typeof(Native.DocInfo));
            info.Name = request.Text("title");
            info.Output = request.Text("output");
            Check(Native.StartDocW(dc, ref info));
            started = true;
            string before = Key(pages[0]);
            for (int i = 0; i < pages.Count && !cancelled; i++)
            {
                Request item = pages[i];
                if (Key(item) != before)
                {
                    before = Key(item);
                    if (Native.ResetDCW(dc, For(name, settings, item).Bytes) == IntPtr.Zero)
                        throw new Win32Exception(Marshal.GetLastWin32Error());
                }
                Sheet sheet = new Sheet(dc);
                if (!sheet.Is(item.Numbers("sheet"))) otherPaper = true;
                Check(Native.StartPage(dc));
                if (!item.Flag("blank"))
                {
                    IntPtr page = FPDF_LoadPage(document, item.Int("index", 0));
                    if (page == IntPtr.Zero) throw new Refusal("pdf", "A page of the PDF could not be read.");
                    Box place = sheet.Place(item.Numbers("place"));
                    // Drawn as lines and letters, at the printer's own sharpness, unless something
                    // in it is see-through, which printers cannot do.
                    if (request.Flag("picture") || item.Flag("picture") || FPDFPage_HasTransparency(page) != 0
                        || FPDF_RenderPage(dc, page, place.X, place.Y, place.Width, place.Height, 0, flags) == 0)
                        DrawAsPicture(dc, sheet, page, place, flags, dpi);
                    FPDF_ClosePage(page);
                }
                Check(Native.EndPage(dc));
                Program.Say(new Dictionary<string, object> { { "page", i + 1 } });
            }
            if (!cancelled)
            {
                Check(Native.EndDoc(dc));
                started = false;
            }
        }
        finally
        {
            if (started) Native.AbortDoc(dc);
            Native.DeleteDC(dc);
        }
        Program.Say(new Dictionary<string, object> { { cancelled ? "cancelled" : "done", true }, { "otherPaper", otherPaper } });
    }

    static string Key(Request page)
    {
        return page.Int("paper", 0) + " " + page.Flag("landscape") + " " + page.Int("bin", 0);
    }
    static Settings For(string name, Settings settings, Request page)
    {
        Settings one = settings.Copy();
        one.Take(page);
        // The driver brings its own part of the settings into line.
        return Printers.Ask(name, one, IntPtr.Zero, false);
    }
    static void Check(int result)
    {
        if (result > 0) return;
        int error = Marshal.GetLastWin32Error();
        if (error == 0) throw new Refusal("failed", "Windows stopped the job.");
        throw new Win32Exception(error);
    }

    public static void Draw(Request request)
    {
        IntPtr document = Load(request);
        Request item = request.Items("pages")[0];
        double[] size = item.Numbers("sheet");
        Sheet sheet = new Sheet((int)size[0], (int)size[1], request.Int("dpi", 100));
        byte[] picture = new byte[sheet.Width * sheet.Height * 3];
        for (int i = 0; i < picture.Length; i++) picture[i] = 255;
        IntPtr page = FPDF_LoadPage(document, item.Int("index", 0));
        if (page == IntPtr.Zero) throw new Refusal("pdf", "A page of the PDF could not be read.");
        DrawBands(page, sheet.Place(item.Numbers("place")), sheet.Width, sheet.Height, Flags(request),
            delegate(IntPtr bits, int left, int top, int width, int height)
            {
                byte[] row = new byte[width * 4];
                for (int y = 0; y < height; y++)
                {
                    Marshal.Copy(new IntPtr(bits.ToInt64() + (long)y * row.Length), row, 0, row.Length);
                    int to = ((top + y) * sheet.Width + left) * 3;
                    for (int x = 0; x < width; x++, to += 3)
                    {
                        picture[to] = row[x * 4 + 2];
                        picture[to + 1] = row[x * 4 + 1];
                        picture[to + 2] = row[x * 4];
                    }
                }
            });
        using (FileStream file = File.Create(request.Text("output")))
        {
            byte[] head = Encoding.ASCII.GetBytes("P6\n" + sheet.Width + " " + sheet.Height + "\n255\n");
            file.Write(head, 0, head.Length);
            file.Write(picture, 0, picture.Length);
        }
        Program.Say(new Dictionary<string, object> { { "done", true }, { "transparency", FPDFPage_HasTransparency(page) != 0 } });
    }
}
