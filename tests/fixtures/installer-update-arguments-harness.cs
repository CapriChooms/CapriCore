// SPDX-License-Identifier: GPL-3.0-only
using System;

internal static class CapriPayloadInfo {
    internal static readonly string Sha256="",VoiceSha256="",CameraSha256="";
}

// Prints how Setup reads one argument list: "language|update target", or
// "rejected" when Setup would refuse to start.
internal static class InstallerUpdateArgumentsHarness {
    private static int Main(string[] args) {
        try {
            CapriSetup.WizardArguments parsed=CapriSetup.ParseWizardArguments(args);
            Console.Out.Write(parsed.Language+"|"+parsed.UpdateTarget);
        } catch(ArgumentException) {
            Console.Out.Write("rejected");
        }
        return 0;
    }
}
