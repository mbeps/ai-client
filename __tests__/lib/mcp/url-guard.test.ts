import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "@/config/env";
import { isBlockedIPv6 } from "@/lib/mcp/url-guard/is-blocked-ipv6";
import { isBlockedUrl } from "@/lib/mcp/url-guard/is-blocked-url";
import { isBlockedUrlSync } from "@/lib/mcp/url-guard/is-blocked-url-sync";

// Mock DNS resolver to return controlled results, avoiding network dependency in tests
const { mockDnsResolver } = vi.hoisted(() => ({
  mockDnsResolver: vi.fn().mockResolvedValue(["93.184.216.34"]), // example.com IP
}));

vi.mock("@/lib/mcp/dns-resolver", () => ({
  resolveHostname: mockDnsResolver,
}));

describe("isBlockedUrl", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    // SSRF guard reads the parsed env object; default to blocked
    vi.spyOn(env, "ALLOW_PRIVATE_NETWORK_MCP", "get").mockReturnValue(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = originalEnv;
  });

  describe("unparseable / malformed URLs", () => {
    it("blocks empty string", async () => {
      expect(await isBlockedUrl("")).toBe(true);
    });

    it("blocks plain text", async () => {
      expect(await isBlockedUrl("not-a-url")).toBe(true);
    });

    it("blocks relative path", async () => {
      expect(await isBlockedUrl("/internal/path")).toBe(true);
    });

    it("blocks URL with no scheme", async () => {
      expect(await isBlockedUrl("example.com/path")).toBe(true);
    });
  });

  describe("localhost", () => {
    it("blocks http://localhost", async () => {
      expect(await isBlockedUrl("http://localhost")).toBe(true);
    });

    it("blocks http://localhost:3000", async () => {
      expect(await isBlockedUrl("http://localhost:3000")).toBe(true);
    });

    it("blocks http://localhost:8080/api", async () => {
      expect(await isBlockedUrl("http://localhost:8080/api")).toBe(true);
    });

    it("blocks trailing-dot and .localhost subdomains", async () => {
      expect(await isBlockedUrl("http://localhost.")).toBe(true);
      expect(await isBlockedUrl("http://a.localhost")).toBe(true);
      expect(await isBlockedUrl("http://a.b.localhost")).toBe(true);
      expect(await isBlockedUrl("http://a.localhost.")).toBe(true);
      expect(isBlockedUrlSync("http://localhost.")).toBe(true);
      expect(isBlockedUrlSync("http://a.localhost")).toBe(true);
    });

    it("allows hostnames merely containing localhost as substring", async () => {
      expect(await isBlockedUrl("https://mylocalhost.example.com")).toBe(false);
      expect(isBlockedUrlSync("https://mylocalhost.example.com")).toBe(false);
    });
  });

  describe("loopback IPv4 (127.0.0.0/8)", () => {
    it("blocks 127.0.0.1", async () => {
      expect(await isBlockedUrl("http://127.0.0.1")).toBe(true);
    });

    it("blocks 127.0.0.1 with port", async () => {
      expect(await isBlockedUrl("http://127.0.0.1:3000")).toBe(true);
    });

    it("blocks 127.1.2.3 (upper loopback range)", async () => {
      expect(await isBlockedUrl("http://127.1.2.3")).toBe(true);
    });

    it("blocks 127.255.255.255", async () => {
      expect(await isBlockedUrl("http://127.255.255.255")).toBe(true);
    });
  });

  describe("private IPv4 10.0.0.0/8", () => {
    it("blocks 10.0.0.1", async () => {
      expect(await isBlockedUrl("http://10.0.0.1")).toBe(true);
    });

    it("blocks 10.10.10.10", async () => {
      expect(await isBlockedUrl("http://10.10.10.10")).toBe(true);
    });

    it("blocks 10.255.255.255", async () => {
      expect(await isBlockedUrl("http://10.255.255.255")).toBe(true);
    });
  });

  describe("private IPv4 172.16.0.0/12", () => {
    it("blocks 172.16.0.1", async () => {
      expect(await isBlockedUrl("http://172.16.0.1")).toBe(true);
    });

    it("blocks 172.20.5.5", async () => {
      expect(await isBlockedUrl("http://172.20.5.5")).toBe(true);
    });

    it("blocks 172.31.255.255", async () => {
      expect(await isBlockedUrl("http://172.31.255.255")).toBe(true);
    });

    it("does NOT block 172.15.0.1 (just outside range)", async () => {
      expect(await isBlockedUrl("http://172.15.0.1")).toBe(false);
    });

    it("does NOT block 172.32.0.1 (just outside range)", async () => {
      expect(await isBlockedUrl("http://172.32.0.1")).toBe(false);
    });
  });

  describe("private IPv4 192.168.0.0/16", () => {
    it("blocks 192.168.0.1", async () => {
      expect(await isBlockedUrl("http://192.168.0.1")).toBe(true);
    });

    it("blocks 192.168.1.1", async () => {
      expect(await isBlockedUrl("http://192.168.1.1")).toBe(true);
    });

    it("blocks 192.168.255.255", async () => {
      expect(await isBlockedUrl("http://192.168.255.255")).toBe(true);
    });

    it("does NOT block 192.169.0.1", async () => {
      expect(await isBlockedUrl("http://192.169.0.1")).toBe(false);
    });

    it("does NOT block 192.167.0.1", async () => {
      expect(await isBlockedUrl("http://192.167.0.1")).toBe(false);
    });
  });

  describe("link-local / cloud metadata 169.254.0.0/16", () => {
    it("blocks 169.254.169.254 (AWS metadata endpoint)", async () => {
      expect(await isBlockedUrl("http://169.254.169.254")).toBe(true);
    });

    it("blocks 169.254.0.1", async () => {
      expect(await isBlockedUrl("http://169.254.0.1")).toBe(true);
    });

    it("blocks 169.254.255.255", async () => {
      expect(await isBlockedUrl("http://169.254.255.255")).toBe(true);
    });
  });

  describe("unspecified / current network 0.0.0.0/8", () => {
    it("blocks 0.0.0.0", async () => {
      expect(await isBlockedUrl("http://0.0.0.0")).toBe(true);
    });

    it("blocks 0.1.2.3 in 0.0.0.0/8 range", async () => {
      expect(await isBlockedUrl("http://0.1.2.3")).toBe(true);
    });

    it("blocks 0.0.0.1 and 0.255.255.255", async () => {
      expect(await isBlockedUrl("http://0.0.0.1")).toBe(true);
      expect(await isBlockedUrl("http://0.255.255.255")).toBe(true);
    });
  });

  describe("multicast, reserved, broadcast, and benchmarking IPv4 ranges", () => {
    it("blocks multicast (224.0.0.0/4), reserved (240.0.0.0/4), and broadcast (255.255.255.255)", async () => {
      expect(await isBlockedUrl("http://224.0.0.1")).toBe(true);
      expect(await isBlockedUrl("http://240.0.0.1")).toBe(true);
      expect(await isBlockedUrl("http://255.255.255.255")).toBe(true);
      expect(isBlockedUrlSync("http://224.0.0.1")).toBe(true);
      expect(isBlockedUrlSync("http://255.255.255.255")).toBe(true);
    });

    it("blocks benchmarking 198.18.0.0/15", async () => {
      expect(await isBlockedUrl("http://198.18.0.1")).toBe(true);
      expect(await isBlockedUrl("http://198.19.255.255")).toBe(true);
      expect(isBlockedUrlSync("http://198.18.0.1")).toBe(true);
    });

    it("allows adjacent public IPv4 addresses outside blocked ranges", async () => {
      expect(await isBlockedUrl("http://223.255.255.255")).toBe(false);
      expect(await isBlockedUrl("http://198.17.255.255")).toBe(false);
      expect(await isBlockedUrl("http://198.20.0.1")).toBe(false);
    });
  });

  describe("IPv6 loopback", () => {
    it("blocks [::1]", async () => {
      expect(await isBlockedUrl("http://[::1]")).toBe(true);
    });

    it("blocks [::1] with port", async () => {
      expect(await isBlockedUrl("http://[::1]:8080")).toBe(true);
    });

    it("blocks fully expanded ::1 equivalent [0:0:0:0:0:0:0:1]", async () => {
      expect(await isBlockedUrl("http://[0:0:0:0:0:0:0:1]")).toBe(true);
    });

    it("blocks zero-padded expanded ::1 [0000:0000:0000:0000:0000:0000:0000:0001]", async () => {
      expect(
        await isBlockedUrl("http://[0000:0000:0000:0000:0000:0000:0000:0001]"),
      ).toBe(true);
    });
  });

  describe("IPv6 link-local fe80::/10", () => {
    it("blocks [fe80::1]", async () => {
      expect(await isBlockedUrl("http://[fe80::1]")).toBe(true);
    });

    it("blocks [fe90::1]", async () => {
      expect(await isBlockedUrl("http://[fe90::1]")).toBe(true);
    });

    it("blocks [fea0::1]", async () => {
      expect(await isBlockedUrl("http://[fea0::1]")).toBe(true);
    });

    it("blocks [feb0::1]", async () => {
      expect(await isBlockedUrl("http://[feb0::1]")).toBe(true);
    });

    it("allows [fe8::1] (0x0fe8, outside fe80::/10)", async () => {
      expect(await isBlockedUrl("http://[fe8::1]")).toBe(false);
    });
  });

  describe("IPv6 ULA fc00::/7", () => {
    it("blocks [fc00::1]", async () => {
      expect(await isBlockedUrl("http://[fc00::1]")).toBe(true);
    });

    it("blocks [fd00::1]", async () => {
      expect(await isBlockedUrl("http://[fd00::1]")).toBe(true);
    });
  });

  describe("IPv4-mapped IPv6", () => {
    it("blocks [::ffff:192.168.1.1] (normalized to hex by URL parser)", async () => {
      expect(await isBlockedUrl("http://[::ffff:192.168.1.1]")).toBe(true);
    });

    it("blocks [::ffff:10.0.0.1] (normalized to hex by URL parser)", async () => {
      expect(await isBlockedUrl("http://[::ffff:10.0.0.1]")).toBe(true);
    });

    it("blocks [::ffff:127.0.0.1] loopback (normalized to hex by URL parser)", async () => {
      expect(await isBlockedUrl("http://[::ffff:127.0.0.1]")).toBe(true);
    });

    it("blocks [::ffff:169.254.169.254] link-local / cloud metadata", async () => {
      expect(await isBlockedUrl("http://[::ffff:169.254.169.254]")).toBe(true);
    });

    it("allows public IPv4-mapped IPv6 [::ffff:8.8.8.8]", async () => {
      expect(await isBlockedUrl("http://[::ffff:8.8.8.8]")).toBe(false);
    });

    it("blocks fully expanded [0:0:0:0:0:ffff:127.0.0.1]", async () => {
      expect(await isBlockedUrl("http://[0:0:0:0:0:ffff:127.0.0.1]")).toBe(true);
    });

    it("handles non-hex or out-of-range hex groups in IPv4-mapped IPv6", () => {
      expect(isBlockedIPv6("::ffff:zzzz:1234")).toBe(false);
      expect(isBlockedIPv6("::ffff:1234:zzzz")).toBe(false);
      expect(isBlockedIPv6("::ffff:10000:1")).toBe(false);
      expect(isBlockedIPv6("::ffff:1:10000")).toBe(false);
      expect(isBlockedIPv6("::ffff:-1:1")).toBe(false);
      expect(isBlockedIPv6("::ffff:1:-1")).toBe(false);
      expect(isBlockedIPv6("0:0:0:0:0:ffff:7f00:1")).toBe(true);
      expect(isBlockedIPv6("0:0:0:0:0:ffff:808:808")).toBe(false);
    });
  });

  describe("IPv6 special-use ranges (IPv4-compatible, NAT64, 6to4, multicast, zone IDs)", () => {
    it("blocks IPv4-compatible ::/96 [::127.0.0.1]", async () => {
      expect(await isBlockedUrl("http://[::127.0.0.1]")).toBe(true);
    });

    it("blocks NAT64 64:ff9b::/96 and 64:ff9b:1::/48", async () => {
      expect(await isBlockedUrl("http://[64:ff9b::127.0.0.1]")).toBe(true);
      expect(await isBlockedUrl("http://[64:ff9b:1::1]")).toBe(true);
    });

    it("blocks 6to4 2002::/16 with private embedded IPv4 and allows public", async () => {
      expect(await isBlockedUrl("http://[2002:7f00:0001::1]")).toBe(true);
      expect(await isBlockedUrl("http://[2002:0808:0808::1]")).toBe(false);
    });

    it("blocks multicast ff00::/8 [ff02::1]", async () => {
      expect(await isBlockedUrl("http://[ff02::1]")).toBe(true);
    });

    it("strips zone IDs before checking IPv6 ranges", () => {
      expect(isBlockedIPv6("::1%lo")).toBe(true);
      expect(isBlockedIPv6("fe80::1%eth0")).toBe(true);
      expect(isBlockedIPv6("%eth0")).toBe(false);
    });
  });

  describe("IPv6 unspecified address", () => {
    it("blocks [::]", async () => {
      expect(await isBlockedUrl("http://[::]")).toBe(true);
    });

    it("blocks [0:0:0:0:0:0:0:0]", async () => {
      expect(await isBlockedUrl("http://[0:0:0:0:0:0:0:0]")).toBe(true);
    });
  });

  describe("ALLOW_PRIVATE_NETWORK_MCP toggle", () => {
    // is-blocked-url* now reads the parsed `env` object, so stub it directly
    it("blocks localhost by default (env=false)", async () => {
      vi.spyOn(env, "ALLOW_PRIVATE_NETWORK_MCP", "get").mockReturnValue(false);
      expect(await isBlockedUrl("http://localhost")).toBe(true);
    });

    it("allows localhost when env is true", async () => {
      vi.spyOn(env, "ALLOW_PRIVATE_NETWORK_MCP", "get").mockReturnValue(true);
      expect(await isBlockedUrl("http://localhost")).toBe(false);
    });

    it("allows private IPv4 when env is true", async () => {
      vi.spyOn(env, "ALLOW_PRIVATE_NETWORK_MCP", "get").mockReturnValue(true);
      expect(await isBlockedUrl("http://192.168.1.1")).toBe(false);
    });

    it("still blocks unparseable URLs even when env is true", async () => {
      vi.spyOn(env, "ALLOW_PRIVATE_NETWORK_MCP", "get").mockReturnValue(true);
      expect(await isBlockedUrl("not-a-url")).toBe(true);
    });

    it("still blocks file:// URLs even when env is true (protocol ordering)", async () => {
      vi.spyOn(env, "ALLOW_PRIVATE_NETWORK_MCP", "get").mockReturnValue(true);
      expect(await isBlockedUrl("file:///etc/passwd")).toBe(true);
      expect(isBlockedUrlSync("file:///etc/passwd")).toBe(true);
    });
  });

  describe("safe public URLs", () => {
    it("allows https://example.com", async () => {
      expect(await isBlockedUrl("https://example.com")).toBe(false);
    });

    it("allows https://api.example.com/v1/tools", async () => {
      expect(await isBlockedUrl("https://api.example.com/v1/tools")).toBe(
        false,
      );
    });

    it("allows http://8.8.8.8 (Google DNS)", async () => {
      expect(await isBlockedUrl("http://8.8.8.8")).toBe(false);
    });

    it("allows http://1.1.1.1 (Cloudflare)", async () => {
      expect(await isBlockedUrl("http://1.1.1.1")).toBe(false);
    });

    it("allows https://openrouter.ai/api/v1", async () => {
      expect(await isBlockedUrl("https://openrouter.ai/api/v1")).toBe(false);
    });

    it("allows http://172.15.0.1 (just below private range)", async () => {
      expect(await isBlockedUrl("http://172.15.0.1")).toBe(false);
    });

    it("allows a public IPv6 address [2001:db8::1]", async () => {
      expect(await isBlockedUrl("http://[2001:db8::1]")).toBe(false);
    });
  });

  describe("non-HTTP schemes", () => {
    it("blocks ftp:// scheme", async () => {
      expect(await isBlockedUrl("ftp://ftp.example.com")).toBe(true);
      expect(isBlockedUrlSync("ftp://ftp.example.com")).toBe(true);
    });

    it("blocks wss:// scheme", async () => {
      expect(await isBlockedUrl("wss://events.example.com")).toBe(true);
      expect(isBlockedUrlSync("wss://events.example.com")).toBe(true);
    });

    it("blocks file:// scheme", async () => {
      expect(await isBlockedUrl("file:///etc/passwd")).toBe(true);
      expect(isBlockedUrlSync("file:///etc/passwd")).toBe(true);
    });
  });

  describe("DNS resolution", () => {
    beforeEach(() => {
      // Reset DNS mock to defaults for this section
      mockDnsResolver.mockReset();
    });

    afterEach(() => {
      // Restore default mock behaviour
      mockDnsResolver.mockResolvedValue(["93.184.216.34"]);
    });

    it("blocks hostname that resolves to a private IPv4 address (DNS rebind)", async () => {
      mockDnsResolver.mockResolvedValue(["192.168.1.100"]);
      expect(await isBlockedUrl("http://innocent-looking.example.com")).toBe(
        true,
      );
    });

    it("blocks hostname that resolves to a loopback address", async () => {
      mockDnsResolver.mockResolvedValue(["127.0.0.1"]);
      expect(await isBlockedUrl("http://dns-rebind.attack.com")).toBe(true);
    });

    it("blocks hostname that resolves to a link-local / metadata address", async () => {
      mockDnsResolver.mockResolvedValue(["169.254.169.254"]);
      expect(await isBlockedUrl("http://metadata.attack.example.com")).toBe(
        true,
      );
    });

    it("blocks hostname that resolves to a private IPv6 address (ULA)", async () => {
      mockDnsResolver.mockResolvedValue(["fc00::1"]);
      expect(await isBlockedUrl("http://ula.example.com")).toBe(true);
    });

    it("blocks hostname that resolves to a link-local IPv6 address", async () => {
      mockDnsResolver.mockResolvedValue(["fe80::1"]);
      expect(await isBlockedUrl("http://link-local.example.com")).toBe(true);
    });

    it("blocks when DNS resolution fails (safety default)", async () => {
      mockDnsResolver.mockRejectedValue(new Error("DNS failure"));
      expect(await isBlockedUrl("http://dns-failure.example.com")).toBe(true);
    });

    it("allows hostname that resolves only to public IPv6", async () => {
      mockDnsResolver.mockResolvedValue(["2001:db8::1"]);
      expect(await isBlockedUrl("http://public-v6.example.com")).toBe(false);
    });

    it("skips DNS when hostname is already an IP literal", async () => {
      // IP literals are handled by the sync fast path, DNS should not be called
      await isBlockedUrl("http://8.8.8.8");
      expect(mockDnsResolver).not.toHaveBeenCalled();
    });

    it("skips DNS when hostname matches sync blocked list", async () => {
      await isBlockedUrl("http://localhost");
      expect(mockDnsResolver).not.toHaveBeenCalled();
    });

    // DNS rebinding hardening (F-03/SEC-05): resolveHostname returns [] when
    // both A and AAAA lookups fail gracefully — an empty result must block,
    // not allow.
    it("blocks hostname resolving to empty address list (silent DNS failure)", async () => {
      mockDnsResolver.mockResolvedValue([]);
      expect(await isBlockedUrl("http://empty-dns.example.com")).toBe(true);
    });

    it("blocks hostname whose resolved addresses include a private IP mixed with public IPs", async () => {
      mockDnsResolver.mockResolvedValue(["93.184.216.34", "10.0.0.5"]);
      expect(await isBlockedUrl("http://mixed.example.com")).toBe(true);
    });

    it("re-checks every resolved address on each call (no cached trust)", async () => {
      mockDnsResolver
        .mockResolvedValueOnce(["93.184.216.34"]) // first call: public → allowed
        .mockResolvedValueOnce(["192.168.1.1"]); // second call: rotated DNS → blocked
      expect(await isBlockedUrl("http://rotating.example.com")).toBe(false);
      expect(await isBlockedUrl("http://rotating.example.com")).toBe(true);
    });

    it("blocks when DNS resolution times out after 5s", async () => {
      vi.useFakeTimers();
      mockDnsResolver.mockReturnValue(new Promise(() => {})); // never resolves
      const promise = isBlockedUrl("http://hanging.example.com");
      await vi.advanceTimersByTimeAsync(5001);
      const result = await promise;
      expect(result).toBe(true);
      vi.useRealTimers();
    });

    it("cleans up timeout timer when DNS resolution succeeds", async () => {
      vi.useFakeTimers();
      const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
      mockDnsResolver.mockResolvedValue(["93.184.216.34"]);
      const promise = isBlockedUrl("http://cleantimer.example.com");
      await promise;
      expect(clearTimeoutSpy).toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      vi.useRealTimers();
    });

    it("handles URL parse failure inside isBlockedUrl body defensively", async () => {
      const origURL = globalThis.URL;
      let count = 0;
      vi.spyOn(globalThis, "URL").mockImplementation(function (this: any, ...args: any[]) {
        count++;
        if (count === 1) {
          // isBlockedUrlSync passes
          return new origURL(args[0], args[1]);
        }
        // isBlockedUrl second call throws
        throw new Error("corrupted url");
      } as any);

      expect(await isBlockedUrl("https://defensive-check.example.com")).toBe(true);
      vi.restoreAllMocks();
    });
  });
});

describe("isBlockedIPv6 direct checks", () => {
  it("validates IPv4-mapped IPv6 addresses", () => {
    expect(isBlockedIPv6("::ffff:192.168.1.1")).toBe(true);
    expect(isBlockedIPv6("::ffff:8.8.8.8")).toBe(false);
  });

  it("handles empty or invalid first group", () => {
    expect(isBlockedIPv6("::")).toBe(true);
    expect(isBlockedIPv6("zzzz::1")).toBe(false);
  });

  it("handles malformed IPv6 and trailing IPv4 edge cases", () => {
    expect(isBlockedIPv6("")).toBe(false);
    expect(isBlockedIPv6("a::b::c")).toBe(false);
    expect(isBlockedIPv6("1:2:3:4:5:6:7::8")).toBe(false);
    expect(isBlockedIPv6("1:2:3")).toBe(false);
    expect(isBlockedIPv6("1:2:3:4:5:6:7:8:9")).toBe(false);
    expect(isBlockedIPv6("::127.0.0.999")).toBe(false);
    expect(isBlockedIPv6("::127.0.0")).toBe(false);
    expect(isBlockedIPv6("::127.0.0.abc")).toBe(false);
    expect(isBlockedIPv6("0:0:0:0:0:0:127.0.0.1")).toBe(true);
  });

  it("handles split returning empty array to hit defensive fallback", () => {
    const origSplit = String.prototype.split;
    vi.spyOn(String.prototype, "split").mockImplementation(function (this: string, ...args: any[]) {
      if (this === "mock-empty-split") {
        return [] as any;
      }
      return origSplit.apply(this, args as any);
    });

    expect(isBlockedIPv6("mock-empty-split")).toBe(false);
    vi.restoreAllMocks();
  });
});

describe("isBlockedUrlSync", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("blocks localhost (sync)", () => {
    expect(isBlockedUrlSync("http://localhost")).toBe(true);
  });

  it("blocks private IP (sync)", () => {
    expect(isBlockedUrlSync("http://192.168.1.1")).toBe(true);
  });

  it("blocks CGNAT 100.64.0.0/10 IP (sync)", () => {
    expect(isBlockedUrlSync("http://100.64.0.1")).toBe(true);
    expect(isBlockedUrlSync("http://100.127.255.255")).toBe(true);
    expect(isBlockedUrlSync("http://100.128.0.1")).toBe(false);
  });

  it("allows public IP (sync)", () => {
    expect(isBlockedUrlSync("http://8.8.8.8")).toBe(false);
  });

  it("blocks 0.0.0.0/8 (sync)", () => {
    expect(isBlockedUrlSync("http://0.1.2.3")).toBe(true);
  });

  it("blocks non-HTTP protocols (sync)", () => {
    expect(isBlockedUrlSync("ftp://ftp.example.com")).toBe(true);
    expect(isBlockedUrlSync("file:///etc/passwd")).toBe(true);
  });

  it("allows hostname (sync, no DNS)", () => {
    expect(isBlockedUrlSync("https://example.com")).toBe(false);
  });
});
