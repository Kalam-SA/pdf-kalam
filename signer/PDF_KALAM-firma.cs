// Signs with the certificates installed in Windows, for PDF Kalam.
//
// The private key never leaves Windows: this program hands the data to whatever provider holds
// the key (Windows itself, a smart card, or an agent such as Redtrust's), which signs it or
// refuses. It is a program of its own, with its own name, so such an agent can tell it apart.
//
//   PDF_KALAM-firma list                       the certificates that can sign
//   PDF_KALAM-firma chain <thumbprint>         the certificates of its issuers
//   PDF_KALAM-firma sign <thumbprint> <hash>   signs the base64 data on standard input
//   PDF_KALAM-firma trust <time>               whether this computer trusts the first certificate on
//                                              standard input (base64, one a line; the others help
//                                              to reach its issuer) at a time, as 2026-12-28T10:00:00Z;
//                                              it asks nothing of the addresses the certificates name
//   PDF_KALAM-firma revocation <time>          the same input: if this computer trusts the certificate,
//                                              asks its issuers whether it has been revoked
//   PDF_KALAM-firma person                     the full name of the person signed in to Windows, or
//                                              nothing if their account has none
//
// Answers with one line of JSON. Written in C# 5, so the compiler that comes with Windows builds
// it too: see scripts/signer.mjs.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;

[assembly: AssemblyTitle("PDF Kalam: firma con certificados de Windows")]
[assembly: AssemblyProduct("PDF Kalam")]
[assembly: AssemblyCompany("Grupo Kalam")]
[assembly: AssemblyVersion("1.2.0.0")]
[assembly: TargetFramework(".NETFramework,Version=v4.7.2", FrameworkDisplayName = ".NET Framework 4.7.2")]

static class Program
{
    sealed class Refusal : Exception
    {
        public readonly string Code;
        public Refusal(string code, string message) : base(message) { Code = code; }
    }

    static int Main(string[] args)
    {
        string answer;
        int exit = 0;
        try
        {
            string command = args.Length > 0 ? args[0] : "";
            if (command == "list") answer = List();
            else if (command == "chain" && args.Length == 2) answer = Chain(args[1]);
            else if (command == "person") answer = "{\"name\":" + Quote(Person()) + "}";
            else if (command == "sign" && args.Length == 3)
                answer = Sign(args[1], args[2], Convert.FromBase64String(Console.In.ReadToEnd().Trim()));
            else if (command == "trust" && args.Length == 2)
                answer = Trust(args[1], Console.In.ReadToEnd());
            else if (command == "revocation" && args.Length == 2)
                answer = Revocation(args[1], Console.In.ReadToEnd());
            else throw new Refusal("usage",
                "list | person | chain <thumbprint> | sign <thumbprint> <hash> | trust <time> | revocation <time>");
        }
        catch (Exception error)
        {
            Refusal refusal = error as Refusal;
            answer = "{\"error\":{\"code\":" + Quote(refusal != null ? refusal.Code : CodeOf(error))
                + ",\"hresult\":" + Quote("0x" + error.HResult.ToString("X8"))
                + ",\"message\":" + Quote(error.Message) + "}}";
            exit = 1;
        }
        using (Stream output = Console.OpenStandardOutput())
        {
            byte[] bytes = new UTF8Encoding(false).GetBytes(answer + "\n");
            output.Write(bytes, 0, bytes.Length);
        }
        return exit;
    }

    [DllImport("secur32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool GetUserNameExW(int format, StringBuilder name, ref uint size);

    /// <summary>The display name of a domain or Entra ID account. A local one can have none.</summary>
    static string Person()
    {
        const int Display = 3;
        uint size = 512;
        StringBuilder name = new StringBuilder((int)size);
        return GetUserNameExW(Display, name, ref size) ? name.ToString().Trim() : "";
    }

    static string List()
    {
        List<string> items = new List<string>();
        foreach (X509Certificate2 certificate in Personal())
        {
            // Asks only whether there is a key. Opening it could bring up a PIN prompt.
            if (!certificate.HasPrivateKey || !CanSign(certificate)) continue;
            string key = KeyOf(certificate);
            if (key == null) continue;
            items.Add("{\"thumbprint\":" + Quote(certificate.Thumbprint)
                + ",\"key\":" + Quote(key)
                + ",\"certificate\":" + Quote(Convert.ToBase64String(certificate.RawData)) + "}");
        }
        return "{\"certificates\":[" + string.Join(",", items.ToArray()) + "]}";
    }

    static string Chain(string thumbprint)
    {
        List<string> items = new List<string>();
        using (X509Chain chain = new X509Chain())
        {
            chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
            chain.ChainPolicy.UrlRetrievalTimeout = TimeSpan.FromSeconds(5);
            chain.Build(Find(thumbprint));
            for (int i = 1; i < chain.ChainElements.Count; i++)
                items.Add(Quote(Convert.ToBase64String(chain.ChainElements[i].Certificate.RawData)));
        }
        return "{\"chain\":[" + string.Join(",", items.ToArray()) + "]}";
    }

    static string Sign(string thumbprint, string hash, byte[] data)
    {
        HashAlgorithmName name;
        if (hash == "SHA-256") name = HashAlgorithmName.SHA256;
        else if (hash == "SHA-384") name = HashAlgorithmName.SHA384;
        else if (hash == "SHA-512") name = HashAlgorithmName.SHA512;
        else throw new Refusal("algorithm", "Unknown hash " + hash);
        X509Certificate2 certificate = Find(thumbprint);
        byte[] signature;
        bool valid;
        if (KeyOf(certificate) == "RSA")
        {
            using (RSA key = certificate.GetRSAPrivateKey())
            {
                if (key == null) throw new Refusal("no-key", "No private key");
                signature = key.SignData(data, name, RSASignaturePadding.Pkcs1);
            }
            using (RSA key = certificate.GetRSAPublicKey())
                valid = key.VerifyData(data, signature, name, RSASignaturePadding.Pkcs1);
        }
        else
        {
            using (ECDsa key = certificate.GetECDsaPrivateKey())
            {
                if (key == null) throw new Refusal("no-key", "No private key");
                signature = key.SignData(data, name);
            }
            using (ECDsa key = certificate.GetECDsaPublicKey())
                valid = key.VerifyData(data, signature, name);
        }
        // A provider that signs with some other key must not leave a broken signature in a PDF.
        if (!valid) throw new Refusal("mismatch", "The signature does not match the certificate");
        return "{\"signature\":" + Quote(Convert.ToBase64String(signature)) + "}";
    }

    static string Trust(string time, string input)
    {
        List<X509Certificate2> given = Read(input);
        DateTime at = DateTime.Parse(time, CultureInfo.InvariantCulture);
        List<X509Certificate2> chain = new List<X509Certificate2>();
        X509ChainStatusFlags problems;
        if (Windows) problems = Native.Build(given, at, 0, 0, chain, null);
        else
        {
            // Mono, in the tests on Linux.
            problems = 0;
            using (X509Chain built = new X509Chain())
            {
                built.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
                built.ChainPolicy.VerificationTime = at;
                for (int i = 1; i < given.Count; i++) built.ChainPolicy.ExtraStore.Add(given[i]);
                built.Build(given[0]);
                foreach (X509ChainStatus status in built.ChainStatus) problems |= status.Status;
                foreach (X509ChainElement element in built.ChainElements) chain.Add(element.Certificate);
            }
        }
        List<string> names = new List<string>();
        if (problems != 0)
            // Mono has a Split(char) of its own, which .NET Framework lacks.
            foreach (string name in problems.ToString().Split(new char[] { ',' })) names.Add(Quote(name.Trim()));
        List<string> items = new List<string>();
        foreach (X509Certificate2 certificate in chain)
            items.Add(Quote(Convert.ToBase64String(certificate.RawData)));
        return "{\"trusted\":" + (problems == 0 ? "true" : "false")
            + ",\"problems\":[" + string.Join(",", names.ToArray())
            + "],\"chain\":[" + string.Join(",", items.ToArray()) + "]}";
    }

    /// Asks the issuers whether the certificates of a chain have been revoked. The addresses to ask
    /// at are written in the certificates, and anyone can write one of those. So first, without the
    /// network, Windows has to trust the chain; only its certificates take part in what follows.
    static string Revocation(string time, string input)
    {
        if (!Windows) throw new Refusal("failed", "Only on Windows");
        List<X509Certificate2> chain = new List<X509Certificate2>();
        DateTime at = DateTime.Parse(time, CultureInfo.InvariantCulture);
        if (Native.Build(Read(input), at, 0, 0, chain, null) != 0)
            return "{\"trusted\":false,\"certificates\":[]}";
        // Windows ignores a revocation later than the time it is asked about. So it is asked about
        // now or, once a certificate of the chain has expired, about the end of its validity.
        DateTime latest = DateTime.Now;
        foreach (X509Certificate2 certificate in chain)
            if (certificate.NotAfter.AddMinutes(-1) < latest) latest = certificate.NotAfter.AddMinutes(-1);
        List<string> items = new List<string>();
        Native.Build(chain, latest, Native.CheckAllButRoot | Native.TimeoutForAll, 12000,
            new List<X509Certificate2>(), items);
        return "{\"trusted\":true,\"certificates\":[" + string.Join(",", items.ToArray()) + "]}";
    }

    static readonly bool Windows = Environment.OSVersion.Platform == PlatformID.Win32NT;

    static List<X509Certificate2> Read(string input)
    {
        List<X509Certificate2> given = new List<X509Certificate2>();
        foreach (string line in input.Split(new char[] { '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries))
            given.Add(new X509Certificate2(Convert.FromBase64String(line)));
        return given;
    }

    /// Windows' own chain building. .NET Framework's X509Chain cannot be told not to download the
    /// issuers a certificate names (its "authority information access"), even without revocation.
    static class Native
    {
        public const uint CheckAllButRoot = 0x40000000; // CERT_CHAIN_REVOCATION_CHECK_CHAIN_EXCLUDE_ROOT
        public const uint TimeoutForAll = 0x08000000; // CERT_CHAIN_REVOCATION_ACCUMULATIVE_TIMEOUT
        const uint NoIssuerDownloads = 0x00002000; // CERT_CHAIN_DISABLE_AIA

        [StructLayout(LayoutKind.Sequential)]
        struct Identifiers { public uint Count; public IntPtr List; }
        [StructLayout(LayoutKind.Sequential)]
        struct Usage { public uint Type; public Identifiers Of; } // Nested, so it is aligned as in C.
        [StructLayout(LayoutKind.Sequential)]
        struct Parameters
        {
            public uint Size;
            public Usage Requested, Issuance;
            public uint Timeout; // Milliseconds.
            public int CheckFreshness;
            public uint Freshness;
            public IntPtr CacheResync, StrongSign;
            public uint StrongSignFlags;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct Context { public uint Size, Errors, Info, Count; public IntPtr Chains; }
        [StructLayout(LayoutKind.Sequential)]
        struct Simple { public uint Size, Errors, Info, Count; public IntPtr Elements; }
        [StructLayout(LayoutKind.Sequential)]
        struct Element { public uint Size; public IntPtr Certificate; public uint Errors, Info; public IntPtr Revocation; }
        [StructLayout(LayoutKind.Sequential)]
        struct RevocationInfo
        {
            public uint Size, Result;
            public IntPtr Oid, Specific;
            public int HasFreshness;
            public uint Freshness;
            public IntPtr List;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct ListInfo { public uint Size; public IntPtr Base, Delta, Entry; public int InDelta; }
        [StructLayout(LayoutKind.Sequential)]
        struct ListEntry { public uint SerialSize; public IntPtr Serial; public uint DateLow, DateHigh; }

        [DllImport("crypt32.dll", SetLastError = true)]
        static extern bool CertGetCertificateChain(IntPtr engine, IntPtr certificate, ref long time,
            IntPtr store, ref Parameters parameters, uint flags, IntPtr reserved, out IntPtr context);
        [DllImport("crypt32.dll")]
        static extern void CertFreeCertificateChain(IntPtr context);

        static T At<T>(IntPtr address) { return (T)Marshal.PtrToStructure(address, typeof(T)); }

        /// The problems Windows finds in the chain of given[0]; the others help to complete it. Adds
        /// its certificates to `chain` and, when asked to check revocation, what is known of each.
        public static X509ChainStatusFlags Build(List<X509Certificate2> given, DateTime at, uint flags,
            uint timeout, List<X509Certificate2> chain, List<string> revocation)
        {
            IntPtr store = Memory(given);
            Parameters parameters = new Parameters();
            parameters.Size = (uint)Marshal.SizeOf(typeof(Parameters));
            parameters.Timeout = timeout;
            long time = at.ToFileTimeUtc();
            IntPtr context;
            if (!CertGetCertificateChain(IntPtr.Zero, given[0].Handle, ref time, store, ref parameters,
                flags | NoIssuerDownloads, IntPtr.Zero, out context))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            Context found = At<Context>(context);
            Simple simple = At<Simple>(Marshal.ReadIntPtr(found.Chains));
            for (int i = 0; i < simple.Count; i++)
            {
                Element element = At<Element>(Marshal.ReadIntPtr(simple.Elements, i * IntPtr.Size));
                chain.Add(new X509Certificate2(element.Certificate));
                // The root is trusted for being in Windows; nobody else answers for it.
                bool root = i == simple.Count - 1 && (simple.Errors & (uint)X509ChainStatusFlags.PartialChain) == 0;
                if (revocation != null && !root) revocation.Add(Describe(element));
            }
            CertFreeCertificateChain(context);
            CertCloseStore(store, 0);
            GC.KeepAlive(given);
            // A chain that reaches its root through a trust list is made of several.
            return (X509ChainStatusFlags)found.Errors;
        }

        static string Describe(Element element)
        {
            if ((element.Errors & (uint)X509ChainStatusFlags.Revoked) != 0)
            {
                string date = "null";
                if (element.Revocation != IntPtr.Zero)
                {
                    IntPtr list = At<RevocationInfo>(element.Revocation).List;
                    IntPtr entry = list == IntPtr.Zero ? IntPtr.Zero : At<ListInfo>(list).Entry;
                    if (entry != IntPtr.Zero)
                    {
                        ListEntry revoked = At<ListEntry>(entry);
                        long ticks = ((long)revoked.DateHigh << 32) | revoked.DateLow;
                        date = Quote(DateTime.FromFileTimeUtc(ticks)
                            .ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture));
                    }
                }
                return "{\"status\":\"revoked\",\"date\":" + date + "}";
            }
            // Good only when an issuer said so.
            bool good = element.Revocation != IntPtr.Zero
                && At<RevocationInfo>(element.Revocation).Result == 0
                && (element.Errors & (uint)(X509ChainStatusFlags.RevocationStatusUnknown
                    | X509ChainStatusFlags.OfflineRevocation)) == 0;
            return "{\"status\":" + (good ? "\"good\"" : "\"unknown\"") + "}";
        }

        [DllImport("crypt32.dll", SetLastError = true)]
        static extern IntPtr CertOpenStore(IntPtr provider, uint encoding, IntPtr key, uint flags, IntPtr data);
        [DllImport("crypt32.dll", SetLastError = true)]
        static extern bool CertAddCertificateContextToStore(IntPtr store, IntPtr certificate, uint disposition, IntPtr added);
        [DllImport("crypt32.dll")]
        static extern bool CertCloseStore(IntPtr store, uint flags);

        /// A store in memory with these certificates.
        static IntPtr Memory(List<X509Certificate2> certificates)
        {
            IntPtr store = CertOpenStore(new IntPtr(2), 0, IntPtr.Zero, 0, IntPtr.Zero); // CERT_STORE_PROV_MEMORY
            if (store == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
            foreach (X509Certificate2 certificate in certificates)
                if (!CertAddCertificateContextToStore(store, certificate.Handle, 4, IntPtr.Zero)) // CERT_STORE_ADD_ALWAYS
                    throw new Win32Exception(Marshal.GetLastWin32Error());
            return store;
        }
    }

    static X509Certificate2Collection Personal()
    {
        X509Store store = new X509Store(StoreName.My, StoreLocation.CurrentUser);
        store.Open(OpenFlags.ReadOnly);
        return store.Certificates; // The store stays open for as long as this program runs.
    }

    static X509Certificate2 Find(string thumbprint)
    {
        foreach (X509Certificate2 certificate in Personal())
            if (string.Equals(certificate.Thumbprint, thumbprint, StringComparison.OrdinalIgnoreCase))
                return certificate;
        throw new Refusal("not-found", "The certificate is no longer in the store");
    }

    static bool CanSign(X509Certificate2 certificate)
    {
        // The certificates Windows gives a computer that joins an organization are not a person's.
        if (certificate.Issuer.IndexOf("CN=MS-Organization-", StringComparison.OrdinalIgnoreCase) >= 0)
            return false;
        foreach (X509Extension extension in certificate.Extensions)
        {
            X509KeyUsageExtension usage = extension as X509KeyUsageExtension;
            if (usage != null)
                return (usage.KeyUsages
                    & (X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.NonRepudiation)) != 0;
        }
        return true;
    }

    /// RSA, or the name of the key's curve; null for a key PDF Kalam cannot sign with.
    static string KeyOf(X509Certificate2 certificate)
    {
        string algorithm = certificate.GetKeyAlgorithm();
        if (algorithm == "1.2.840.113549.1.1.1") return "RSA";
        if (algorithm != "1.2.840.10045.2.1") return null;
        string curve = BitConverter.ToString(certificate.GetKeyAlgorithmParameters());
        if (curve == "06-08-2A-86-48-CE-3D-03-01-07") return "P-256";
        if (curve == "06-05-2B-81-04-00-22") return "P-384";
        if (curve == "06-05-2B-81-04-00-23") return "P-521";
        return null;
    }

    static string CodeOf(Exception error)
    {
        switch (unchecked((uint)error.HResult))
        {
            case 0x800704C7: // ERROR_CANCELLED
            case 0x8010006E: // SCARD_W_CANCELLED_BY_USER
            case 0x80090036: // NTE_USER_CANCELLED
                return "cancelled";
            case 0x80070005: // E_ACCESSDENIED
            case 0x80090010: // NTE_PERM
            case 0x80090022: // NTE_SILENT_CONTEXT
                return "denied";
            case 0x8009000D: // NTE_NO_KEY
            case 0x80090011: // NTE_NOT_FOUND
            case 0x80090016: // NTE_BAD_KEYSET
            case 0x80090019: // NTE_KEYSET_NOT_DEF
                return "no-key";
            case 0x80090008: // NTE_BAD_ALGID
            case 0x80090029: // NTE_NOT_SUPPORTED
                return "algorithm";
            default:
                return "failed";
        }
    }

    static string Quote(string text)
    {
        StringBuilder quoted = new StringBuilder("\"");
        foreach (char c in text ?? "")
        {
            if (c == '"' || c == '\\') quoted.Append('\\').Append(c);
            else if (c < ' ') quoted.Append("\\u").Append(((int)c).ToString("x4"));
            else quoted.Append(c);
        }
        return quoted.Append('"').ToString();
    }
}
