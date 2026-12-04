// Where: packages/vfs-client-core/pkcs8-secp256k1.ts
// What: Shared PKCS#8 secp256k1 PEM/DER secret key extractor.
// Why: Multiple Workers load icp-cli secp256k1 PEM secrets and must share one hardened DER parser.

export const EC_PRIVATE_KEY_HEADER = "-----BEGIN EC PRIVATE KEY-----";
export const PKCS8_PRIVATE_KEY_HEADER = "-----BEGIN PRIVATE KEY-----";
const PKCS8_PRIVATE_KEY_FOOTER = "-----END PRIVATE KEY-----";
const ID_EC_PUBLIC_KEY_OID_VALUE = Uint8Array.from([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01]);
const SECP256K1_OID_VALUE = Uint8Array.from([0x2b, 0x81, 0x04, 0x00, 0x0a]);

type DerNode = {
  tag: number;
  valueStart: number;
  valueEnd: number;
  nextOffset: number;
};

export function secretKeyFromPkcs8Pem(identityPem: string): Uint8Array {
  const der = pemToDer(identityPem, PKCS8_PRIVATE_KEY_HEADER, PKCS8_PRIVATE_KEY_FOOTER);
  return secretKeyFromPkcs8Der(der);
}

export function secretKeyFromPkcs8Der(der: Uint8Array): Uint8Array {
  const root = readDerNode(der, 0);
  if (root.tag !== 0x30 || root.nextOffset !== der.length) {
    throw new Error("PKCS#8 identity PEM is not a DER sequence");
  }
  const rootChildren = readDerChildren(der, root);
  const algorithm = rootChildren[1];
  const privateKey = rootChildren[2];
  if (!algorithm || algorithm.tag !== 0x30 || !isSecp256k1AlgorithmIdentifier(der, algorithm)) {
    throw new Error("PKCS#8 identity PEM must use secp256k1");
  }
  if (!privateKey || privateKey.tag !== 0x04) {
    throw new Error("PKCS#8 identity PEM is missing private key bytes");
  }
  const ecPrivateKey = readDerNode(der, privateKey.valueStart);
  if (ecPrivateKey.tag !== 0x30 || ecPrivateKey.nextOffset !== privateKey.valueEnd) {
    throw new Error("PKCS#8 identity PEM does not contain an EC private key");
  }
  const ecChildren = readDerChildren(der, ecPrivateKey);
  const secret = ecChildren.find((node) => node.tag === 0x04 && node.valueEnd - node.valueStart === 32);
  if (!secret) {
    throw new Error("PKCS#8 identity PEM does not contain a 32-byte secp256k1 secret");
  }
  return der.slice(secret.valueStart, secret.valueEnd);
}

function pemToDer(pem: string, header: string, footer: string): Uint8Array {
  const lines = pem.trim().split(/\r?\n/u);
  if (lines[0]?.trim() !== header || lines.at(-1)?.trim() !== footer) {
    throw new Error("invalid identity PEM envelope");
  }
  const binary = atob(lines.slice(1, -1).join(""));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function readDerNode(bytes: Uint8Array, offset: number): DerNode {
  if (offset + 2 > bytes.length) {
    throw new Error("truncated DER node");
  }
  const tag = bytes[offset];
  const lengthStart = offset + 1;
  const firstLength = bytes[lengthStart];
  if (firstLength === undefined) {
    throw new Error("truncated DER length");
  }
  if ((firstLength & 0x80) === 0) {
    return derNode(bytes, tag, lengthStart + 1, firstLength);
  }
  const lengthBytes = firstLength & 0x7f;
  if (lengthBytes === 0 || lengthBytes > 4 || lengthStart + lengthBytes >= bytes.length) {
    throw new Error("unsupported DER length");
  }
  // Use unsigned arithmetic; JS bitwise `<<` / `|` produces signed 32-bit integers
  // and would turn 4-byte lengths with MSB=1 negative, bypassing bounds checks.
  let length = 0;
  for (let index = 0; index < lengthBytes; index += 1) {
    length = length * 256 + bytes[lengthStart + 1 + index];
  }
  return derNode(bytes, tag, lengthStart + 1 + lengthBytes, length);
}

function derNode(bytes: Uint8Array, tag: number, valueStart: number, length: number): DerNode {
  if (length < 0 || length > bytes.length - valueStart) {
    throw new Error("DER node length exceeds input");
  }
  const valueEnd = valueStart + length;
  return { tag, valueStart, valueEnd, nextOffset: valueEnd };
}

function readDerChildren(bytes: Uint8Array, parent: DerNode): DerNode[] {
  const children: DerNode[] = [];
  let offset = parent.valueStart;
  while (offset < parent.valueEnd) {
    const child = readDerNode(bytes, offset);
    if (child.nextOffset > parent.valueEnd) {
      throw new Error("DER child exceeds parent");
    }
    children.push(child);
    offset = child.nextOffset;
  }
  return children;
}

function isSecp256k1AlgorithmIdentifier(bytes: Uint8Array, algorithm: DerNode): boolean {
  const children = readDerChildren(bytes, algorithm);
  if (children.length !== 2) return false;
  return (
    isOidNode(bytes, children[0], ID_EC_PUBLIC_KEY_OID_VALUE) &&
    isOidNode(bytes, children[1], SECP256K1_OID_VALUE)
  );
}

function isOidNode(bytes: Uint8Array, node: DerNode | undefined, expectedValue: Uint8Array): boolean {
  if (!node || node.tag !== 0x06 || node.valueEnd - node.valueStart !== expectedValue.length) {
    return false;
  }
  for (let index = 0; index < expectedValue.length; index += 1) {
    if (bytes[node.valueStart + index] !== expectedValue[index]) return false;
  }
  return true;
}
