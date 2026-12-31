import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const recoverySignatureNamespace = "quizgate-recovery@quizgate.app";

// Accept only the canonical OpenSSH Ed25519 wire key. Comments never become signer principals.
export function parentPublicKey(value) {
  if (typeof value !== "string" || value.length > 256 || /[\r\n]/.test(value)) return null;
  const match = /^ssh-ed25519 ([A-Za-z0-9+/]{68})(?:[ \t]+[^\r\n]*)?$/.exec(value.trim());
  if (!match) return null;
  const raw = Buffer.from(match[1], "base64");
  if (raw.length !== 51 || raw.readUInt32BE(0) !== 11 || raw.subarray(4, 15).toString() !== "ssh-ed25519"
      || raw.readUInt32BE(15) !== 32 || raw.toString("base64") !== match[1]) return null;
  return "ssh-ed25519 " + match[1];
}

export function verifyParentRecoverySignature(publicKey, challenge, signature) {
  const key = parentPublicKey(publicKey);
  if (!key || typeof signature !== "string" || signature.length > 4096 ||
      !signature.startsWith("-----BEGIN SSH SIGNATURE-----")) return false;
  const dir = mkdtempSync(join(tmpdir(), "qg-signature-"));
  try {
    const signers = join(dir, "signers");
    const sig = join(dir, "proof.sig");
    writeFileSync(signers, `quizgate-parent namespaces="${recoverySignatureNamespace}" ${key}\n`, { mode: 0o600 });
    writeFileSync(sig, signature, { mode: 0o600 });
    execFileSync("ssh-keygen", ["-Y", "verify", "-f", signers, "-I", "quizgate-parent",
      "-n", recoverySignatureNamespace, "-s", sig], { input: challenge, stdio: ["pipe", "ignore", "ignore"], timeout: 2000 });
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
