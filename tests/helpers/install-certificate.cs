// Test only: puts a made-up certificate and its key in the personal store of Mono, which stands
// in for the one in Windows. Given no password, makes the certificate a trusted authority instead.
using System;
using System.IO;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
static class Install
{
    static void Main(string[] args)
    {
        if (args.Length == 1)
        {
            X509Store roots = new X509Store(StoreName.Root, StoreLocation.CurrentUser);
            roots.Open(OpenFlags.ReadWrite);
            roots.Add(new X509Certificate2(args[0]));
            roots.Close();
            return;
        }
        X509Certificate2 certificate = new X509Certificate2(args[0], args[1], X509KeyStorageFlags.Exportable);
        X509Store store = new X509Store(StoreName.My, StoreLocation.CurrentUser);
        store.Open(OpenFlags.ReadWrite);
        store.Add(certificate);
        store.Close();
        // Mono finds a certificate's key by the digest of the part its issuer signs, which comes
        // after the 4 bytes that open the certificate and has 4 of its own.
        byte[] raw = certificate.RawData;
        int length = 4 + (raw[6] << 8 | raw[7]);
        CspParameters container = new CspParameters();
        container.KeyContainerName =
            BitConverter.ToString(SHA256.Create().ComputeHash(raw, 4, length)).Replace("-", "");
        // It keeps only keys it made itself, so one is made and its file then given ours.
        using (RSACryptoServiceProvider made = new RSACryptoServiceProvider(container))
        {
            string ours = ((RSA)certificate.PrivateKey).ToXmlString(true);
            string own = made.ToXmlString(true);
            string folder = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), ".mono", "keypairs");
            foreach (string file in Directory.GetFiles(folder))
                File.WriteAllText(file, File.ReadAllText(file).Replace(own, ours));
        }
    }
}
