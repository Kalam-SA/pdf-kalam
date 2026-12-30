// Run by the installer before it touches anything: is the installed program open, for anybody in the
// computer? Then it answers 1 and the installation stops, because an open program may have a PDF
// without saving, and Windows Installer would close it or leave half of it until the next restart.
//   PDF_KALAM-abierto.exe "C:\Program Files\PDF Kalam\." <UILevel>
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

static class Abierto {
  const string Program = "PDF Kalam.exe";
  const int SharingViolation = unchecked((int)0x80070020);

  static int Main(string[] args) {
    if (args.Length < 1) return 0;
    string file = Path.Combine(Path.GetFullPath(args[0]), Program);
    // Above the basic level there is a person in front of the installer.
    int level;
    bool visible = args.Length > 1 && int.TryParse(args[1], out level) && level > 2;
    while (IsOpen(file)) {
      if (!visible) return 1;
      if (MessageBox.Show(
            Message(),
            "PDF Kalam", MessageBoxButtons.RetryCancel, MessageBoxIcon.Warning) != DialogResult.Retry)
        return 1;
    }
    return 0;
  }

  static string Message() {
    switch (CultureInfo.CurrentUICulture.TwoLetterISOLanguageName) {
      case "es": return "PDF Kalam está abierto. Guarda tus documentos, cierra todas sus ventanas y pulsa Reintentar.";
      case "pt": return "O PDF Kalam está aberto. Guarde os seus documentos, feche todas as janelas e prima Repetir.";
      default: return "PDF Kalam is open. Save your documents, close all its windows and press Retry.";
    }
  }

  static bool IsOpen(string file) {
    // An antivirus may be reading it, or the program may be closing.
    for (int i = 0; i < 6; i++) {
      if (!Locked(file) && !Running(file)) return false;
      Thread.Sleep(500);
    }
    return true;
  }

  // Windows does not let anybody write in the .exe of a program that is running. Nothing is written.
  static bool Locked(string file) {
    try {
      using (new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite | FileShare.Delete)) { }
      return false;
    } catch (IOException error) {
      return Marshal.GetHRForException(error) == SharingViolation;
    } catch (UnauthorizedAccessException) {
      return false; // Not an administrator yet: see Running.
    }
  }

  static bool Running(string file) {
    foreach (Process one in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(Program))) {
      try {
        if (string.Equals(one.MainModule.FileName, file, StringComparison.OrdinalIgnoreCase)) return true;
      } catch (Exception) {
        // Another person's, or gone.
      }
    }
    return false;
  }
}
