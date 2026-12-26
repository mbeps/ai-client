import { isBlockedIPv4 } from "@/lib/mcp/url-guard/is-blocked-ipv4";

/** Parses an embedded dotted-quad IPv4 suffix into two 16-bit IPv6 hextets. */
function parseEmbeddedIPv4(part: string): [number, number] | null {
  const octets = part.split(".");
  if (octets.length !== 4) return null;

  const nums = octets.map((o) => (/^\d{1,3}$/.test(o) ? Number(o) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return null;

  return [(nums[0] << 8) | nums[1], (nums[2] << 8) | nums[3]];
}

/** Parses one colon-delimited side of an IPv6 address into 16-bit hextets. */
function parseHextetSide(
  side: string,
  allowTrailingIPv4: boolean,
): number[] | null {
  if (side === "") return [];

  const parts = side.split(":");
  const hextets: number[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (allowTrailingIPv4 && i === parts.length - 1 && part.includes(".")) {
      const embedded = parseEmbeddedIPv4(part);
      if (!embedded) return null;
      hextets.push(embedded[0], embedded[1]);
      continue;
    }

    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    hextets.push(Number.parseInt(part, 16));
  }

  return hextets;
}

/** Parses an IPv6 string (stripping any zone ID) into eight 16-bit hextets, or `null` if invalid. */
function parseIPv6(ip: string): Uint16Array | null {
  const zoneIdx = ip.indexOf("%");
  const normalized = (zoneIdx === -1 ? ip : ip.slice(0, zoneIdx)).toLowerCase();
  if (!normalized) return null;

  const halves = normalized.split("::");
  if (halves.length === 0 || halves.length > 2) return null;

  if (halves.length === 1) {
    const hextets = parseHextetSide(halves[0], true);
    if (hextets?.length !== 8) return null;
    return Uint16Array.from(hextets);
  }

  const left = parseHextetSide(halves[0], false);
  const right = parseHextetSide(halves[1], true);
  if (!left || !right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  const out = new Uint16Array(8);
  out.set(left, 0);
  out.set(right, left.length + missing);
  return out;
}

/** Returns `true` if all hextets in `[start, end)` are zero. */
function areHextetsZero(h: Uint16Array, start: number, end: number): boolean {
  for (let i = start; i < end; i++) {
    if (h[i] !== 0) return false;
  }
  return true;
}

/** Checks whether two 16-bit hextets representing an embedded IPv4 address fall in a blocked range. */
function isEmbeddedIPv4Blocked(high: number, low: number): boolean {
  const ipv4 = `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
  return isBlockedIPv4(ipv4);
}

/**
 * Checks whether an IPv6 address is in a blocked/private range.
 *
 * @param ip - IPv6 address string without brackets (e.g., "::1", "fe80::1")
 * @returns True if IP is in a blocked range, false if public or malformed
 */
export function isBlockedIPv6(ip: string): boolean {
  const h = parseIPv6(ip);
  if (!h) return false;

  // ::/96 — unspecified (::/128), loopback (::1), and IPv4-compatible (::x.x.x.x)
  if (areHextetsZero(h, 0, 6)) return true;

  // ::ffff:0:0/96 — IPv4-mapped IPv6
  if (areHextetsZero(h, 0, 5) && h[5] === 0xffff) {
    return isEmbeddedIPv4Blocked(h[6], h[7]);
  }

  // 64:ff9b::/96 & 64:ff9b:1::/48 — NAT64
  if (
    h[0] === 0x0064 &&
    h[1] === 0xff9b &&
    (h[2] === 0x0001 || areHextetsZero(h, 2, 6))
  ) {
    return true;
  }

  // 2002::/16 — 6to4 (embedded IPv4 in hextets 1..2)
  if (h[0] === 0x2002) {
    return isEmbeddedIPv4Blocked(h[1], h[2]);
  }

  // fc00::/7 — unique local addresses (ULA)
  if ((h[0] & 0xfe00) === 0xfc00) return true;

  // fe80::/10 — link-local
  if ((h[0] & 0xffc0) === 0xfe80) return true;

  // ff00::/8 — multicast
  if ((h[0] & 0xff00) === 0xff00) return true;

  return false;
}
