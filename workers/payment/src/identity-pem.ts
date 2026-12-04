// Where: workers/payment/src/identity-pem.ts
// What: Worker identity loading from icp-cli secp256k1 PEM exports.
// Why: The IAP authority is stored as a Worker secret PEM.

import type { Secp256k1KeyIdentity } from "@icp-sdk/core/identity/secp256k1";
import {
  EC_PRIVATE_KEY_HEADER,
  PKCS8_PRIVATE_KEY_HEADER,
  secretKeyFromPkcs8Pem
} from "@kinic/vfs-client-core/pkcs8-secp256k1";

export async function identityFromPem(identityPem: string): Promise<Secp256k1KeyIdentity> {
  const { Secp256k1KeyIdentity } = await import("@icp-sdk/core/identity/secp256k1");
  const trimmed = identityPem.trim();
  if (trimmed.startsWith(EC_PRIVATE_KEY_HEADER)) {
    return Secp256k1KeyIdentity.fromPem(trimmed);
  }
  if (!trimmed.startsWith(PKCS8_PRIVATE_KEY_HEADER)) {
    throw new Error("identity PEM must be a secp256k1 private key");
  }
  return Secp256k1KeyIdentity.fromSecretKey(secretKeyFromPkcs8Pem(trimmed));
}
