// Where: workers/wiki-generator/src/identity-pem.ts
// What: Worker identity loading from icp-cli secp256k1 PEM exports.
// Why: Cloudflare secrets store PEM text, while icp-cli exports PKCS#8 keys.
import { Secp256k1KeyIdentity } from "@icp-sdk/core/identity/secp256k1";
import {
  EC_PRIVATE_KEY_HEADER,
  PKCS8_PRIVATE_KEY_HEADER,
  secretKeyFromPkcs8Pem
} from "@kinic/vfs-client-core/pkcs8-secp256k1";

export { secretKeyFromPkcs8Pem };

export function identityFromPem(identityPem: string): Secp256k1KeyIdentity {
  const trimmed = identityPem.trim();
  if (trimmed.startsWith(EC_PRIVATE_KEY_HEADER)) {
    return Secp256k1KeyIdentity.fromPem(trimmed);
  }
  if (!trimmed.startsWith(PKCS8_PRIVATE_KEY_HEADER)) {
    throw new Error("identity PEM must be a secp256k1 private key");
  }
  return Secp256k1KeyIdentity.fromSecretKey(secretKeyFromPkcs8Pem(trimmed));
}
