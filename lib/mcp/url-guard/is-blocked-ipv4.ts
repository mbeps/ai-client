/**
 * Checks whether an IPv4 address is in a blocked/private range.
 *
 * @param ip - IPv4 address string to check (e.g., "192.168.1.1")
 * @returns True if IP is in a blocked range, false if public
 */
export function isBlockedIPv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;

  const octets = parts.map(Number);
  if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return false;

  const [a, b] = octets;

  // Loopback (127/8), private (10/8), unspecified (0/8), multicast (224/4), reserved/broadcast (240/4)
  if (a === 127 || a === 10 || a === 0 || a >= 224) return true;
  // 172.16.0.0/12 — private
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16 — private
  if (a === 192 && b === 168) return true;
  // 100.64.0.0/10 — Carrier-Grade NAT (RFC 6598)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 169.254.0.0/16 — link-local / cloud metadata (AWS: 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 198.18.0.0/15 — benchmarking (RFC 2544)
  if (a === 198 && (b === 18 || b === 19)) return true;

  return false;
}
