import bcrypt from "bcrypt-pbkdf";

const encoder = new TextEncoder();
const algorithm = encoder.encode("ssh-ed25519");
const pkcs8Prefix = Uint8Array.of(0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06,
  0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20);

function join(...parts) {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

function uint32(value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
}

function sshString(value) {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  return join(uint32(bytes.length), bytes);
}

function base64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

/** Encode a Web Crypto Ed25519 pair using OpenSSH's documented openssh-key-v1 format. */
export async function createParentKey(passphrase, crypto = globalThis.crypto) {
  if (typeof passphrase !== "string" || passphrase.length < 12 || passphrase.length > 256) {
    throw new Error("Use a passphrase between 12 and 256 characters.");
  }
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const password = encoder.encode(passphrase);
  const derived = new Uint8Array(48);
  let payload, privateFields, secret;
  try {
    if (pkcs8.length !== 48 || pub.length !== 32 || !pkcs8Prefix.every((byte, i) => pkcs8[i] === byte)) {
      throw new Error("This browser cannot export the required Ed25519 format.");
    }
    const publicBlob = join(sshString(algorithm), sshString(pub));
    const check = crypto.getRandomValues(new Uint8Array(4));
    secret = join(pkcs8.subarray(pkcs8Prefix.length), pub);
    privateFields = join(check, check, sshString(algorithm), sshString(pub),
      sshString(secret), sshString("quizgate-parent"));
    const padSize = (16 - privateFields.length % 16) % 16;
    payload = join(privateFields, Uint8Array.from({ length: padSize }, (_, i) => i + 1));
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const rounds = 64;
    if (bcrypt.pbkdf(password, password.length, salt, salt.length, derived, derived.length, rounds) !== 0) {
      throw new Error("Could not protect the private key.");
    }
    const key = await crypto.subtle.importKey("raw", derived.subarray(0, 32), "AES-CTR", false, ["encrypt"]);
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
      { name: "AES-CTR", counter: derived.subarray(32), length: 128 }, key, payload));
    const blob = join(encoder.encode("openssh-key-v1\0"), sshString("aes256-ctr"), sshString("bcrypt"),
      sshString(join(sshString(salt), uint32(rounds))), uint32(1), sshString(publicBlob), sshString(ciphertext));
    return {
      publicKey: "ssh-ed25519 " + base64(publicBlob) + " quizgate-parent\n",
      privateKey: "-----BEGIN OPENSSH PRIVATE KEY-----\n" + base64(blob).match(/.{1,70}/g).join("\n")
        + "\n-----END OPENSSH PRIVATE KEY-----\n",
    };
  } finally {
    pkcs8.fill(0);
    password.fill(0);
    derived.fill(0);
    secret?.fill(0);
    privateFields?.fill(0);
    payload?.fill(0);
  }
}

if (typeof document !== "undefined") {
  const form = document.getElementById("key-generator");
  const button = document.getElementById("create-key");
  const passphrase = document.getElementById("key-passphrase");
  const status = document.getElementById("key-status");
  const downloads = document.getElementById("key-downloads");
  const publicText = document.getElementById("key-public");
  const files = [];
  button.disabled = !globalThis.crypto?.subtle;
  status.textContent = button.disabled ? "This browser does not support local key generation." : "";
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    downloads.hidden = true;
    publicText.hidden = true;
    publicText.textContent = "";
    files.splice(0).forEach((url) => URL.revokeObjectURL(url));
    status.textContent = "Creating and encrypting the signing key on this device…";
    try {
      const result = await createParentKey(passphrase.value);
      for (const [id, text] of [["private-key-download", result.privateKey], ["public-key-download", result.publicKey]]) {
        const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
        files.push(url);
        document.getElementById(id).href = url;
      }
      publicText.textContent = result.publicKey;
      publicText.hidden = false;
      downloads.hidden = false;
      status.textContent = "Key ready. Download both files before leaving this page.";
    } catch {
      status.textContent = "This browser could not create an OpenSSH key. You can register an existing Ed25519 public key in Parent Admin.";
    } finally {
      passphrase.value = "";
      button.disabled = false;
    }
  });
  window.addEventListener("pagehide", () => files.splice(0).forEach((url) => URL.revokeObjectURL(url)));
}
