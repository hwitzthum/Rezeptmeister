import { describe, it, expect, vi, afterEach } from "vitest";
import http from "node:http";
import dns from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import {
  createPinnedLookup,
  isPrivateIpv4,
  isPrivateIpv6,
  isSafeExternalUrl,
  pinnedGet,
} from "../ssrf-guard";

async function withLoopbackServer(
  run: (port: number) => Promise<void>,
): Promise<void> {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("should never be reached");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  try {
    await run(port);
  } finally {
    server.close();
  }
}

describe("isPrivateIpv4", () => {
  it("flags RFC1918 and loopback ranges as private", () => {
    expect(isPrivateIpv4("10.0.0.5")).toBe(true);
    expect(isPrivateIpv4("172.16.0.1")).toBe(true);
    expect(isPrivateIpv4("192.168.1.1")).toBe(true);
    expect(isPrivateIpv4("127.0.0.1")).toBe(true);
    expect(isPrivateIpv4("169.254.169.254")).toBe(true); // cloud metadata
  });

  it("does not flag public addresses", () => {
    expect(isPrivateIpv4("8.8.8.8")).toBe(false);
    expect(isPrivateIpv4("1.1.1.1")).toBe(false);
  });
});

describe("isPrivateIpv6", () => {
  it("flags loopback and unique-local addresses", () => {
    expect(isPrivateIpv6("::1")).toBe(true);
    expect(isPrivateIpv6("fd00::1")).toBe(true);
    expect(isPrivateIpv6("fe80::1")).toBe(true);
  });

  it("does not flag public addresses", () => {
    expect(isPrivateIpv6("2606:4700:4700::1111")).toBe(false);
  });

  it("flags IPv4-mapped addresses regardless of textual form", () => {
    // Dotted-decimal embedded form, as RFC 4291 examples typically show it.
    expect(isPrivateIpv6("::ffff:169.254.169.254")).toBe(true); // cloud metadata
    expect(isPrivateIpv6("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIpv6("0:0:0:0:0:ffff:127.0.0.1")).toBe(true);
    // Fully-hex compressed form — this is what the WHATWG URL parser
    // normalises a bracketed IPv6 literal to (new URL() never preserves
    // the dotted-decimal suffix), so the guard must catch this form too.
    expect(isPrivateIpv6("::ffff:a9fe:a9fe")).toBe(true); // 169.254.169.254
    expect(isPrivateIpv6("::ffff:7f00:1")).toBe(true); // 127.0.0.1
    expect(isPrivateIpv6("::ffff:a00:1")).toBe(true); // 10.0.0.1
  });

  it("does not flag IPv4-mapped public addresses", () => {
    expect(isPrivateIpv6("::ffff:808:808")).toBe(false); // 8.8.8.8
  });
});

describe("unspecified and reserved ranges (mirror backend guard)", () => {
  it("flags the unspecified IPv6 address", () => {
    expect(isPrivateIpv6("::")).toBe(true);
    expect(isPrivateIpv6("0:0:0:0:0:0:0:0")).toBe(true);
  });

  it("flags benchmarking, IETF and multicast IPv4 ranges", () => {
    expect(isPrivateIpv4("198.18.0.1")).toBe(true);
    expect(isPrivateIpv4("198.19.255.254")).toBe(true);
    expect(isPrivateIpv4("192.0.0.8")).toBe(true);
    expect(isPrivateIpv4("224.0.0.1")).toBe(true);
    expect(isPrivateIpv4("239.255.255.250")).toBe(true);
    expect(isPrivateIpv4("198.20.0.1")).toBe(false);
  });

  it("rejects the unspecified IPv6 literal in URLs", async () => {
    expect(await isSafeExternalUrl("http://[::]:8100/")).toBe(false);
  });
});

describe("isSafeExternalUrl", () => {
  it("rejects private IP literals without a network call", async () => {
    expect(await isSafeExternalUrl("http://127.0.0.1/x")).toBe(false);
    expect(await isSafeExternalUrl("http://169.254.169.254/latest")).toBe(false);
    expect(await isSafeExternalUrl("http://10.0.0.5/x")).toBe(false);
  });

  it("rejects non-http(s) schemes", async () => {
    expect(await isSafeExternalUrl("file:///etc/passwd")).toBe(false);
    expect(await isSafeExternalUrl("ftp://example.com/x")).toBe(false);
  });

  it("rejects IPv4-mapped IPv6 literals used to smuggle a private address", async () => {
    // `new URL()` normalises a bracketed IPv6 literal like
    // "[::ffff:169.254.169.254]" to the fully-hex form "[::ffff:a9fe:a9fe]"
    // before .hostname is ever read, so a check that only recognises the
    // dotted-decimal suffix silently lets these through.
    expect(
      await isSafeExternalUrl("https://[::ffff:169.254.169.254]/latest/meta-data/"),
    ).toBe(false);
    expect(await isSafeExternalUrl("http://[::ffff:127.0.0.1]/x")).toBe(false);
    expect(await isSafeExternalUrl("http://[0:0:0:0:0:ffff:10.0.0.5]/x")).toBe(
      false,
    );
  });
});

describe("pinnedGet", () => {
  it("refuses to connect to a private IP literal even though it is the literal request target", async () => {
    // Node never calls the custom lookup for IP literals, so the literal
    // must be rejected by pinnedGet itself — against a listening server,
    // so a refused connection cannot make this test pass by accident.
    await withLoopbackServer(async (port) => {
      await expect(
        pinnedGet(`http://127.0.0.1:${port}/`, {}, 1_000),
      ).rejects.toThrow(/SSRF-Schutz/);
    });
  });

  it("refuses a private IPv6 literal in brackets", async () => {
    await expect(
      pinnedGet("http://[::1]:1/", {}, 1_000),
    ).rejects.toThrow(/SSRF-Schutz/);
  });

  it("pins DNS resolution for the real connection to a validated address (loopback test server via 'localhost')", async () => {
    // "localhost" resolves to 127.0.0.1/::1 — both private — so pinnedGet's
    // own lookup must reject the connection before ever reaching the
    // in-process test server, proving the guard runs at actual connect time
    // (not just against the literal string in the URL).
    await withLoopbackServer(async (port) => {
      await expect(
        pinnedGet(`http://localhost:${port}/`, {}, 1_000),
      ).rejects.toThrow(/SSRF-Schutz/);
    });
  });
});

describe("createPinnedLookup", () => {
  const PUBLIC_RECORDS: LookupAddress[] = [
    { address: "93.184.215.14", family: 4 },
    { address: "2606:2800:21f:cb07:6820:80da:af6b:8b2c", family: 6 },
  ];

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockDns(records: LookupAddress[]) {
    return vi
      .spyOn(dns, "lookup")
      .mockResolvedValue(records as never);
  }

  function callLookup(options: Parameters<ReturnType<typeof createPinnedLookup>>[1]) {
    return new Promise<{
      err: NodeJS.ErrnoException | null;
      address: string | LookupAddress[];
      family?: number;
    }>((resolve) => {
      createPinnedLookup()("bild.example", options, (err, address, family) =>
        resolve({ err, address, family }),
      );
    });
  }

  it("returns all validated addresses when Node asks with all: true (autoSelectFamily)", async () => {
    mockDns(PUBLIC_RECORDS);
    const { err, address } = await callLookup({ all: true, hints: 1024 });
    expect(err).toBeNull();
    expect(address).toEqual(PUBLIC_RECORDS);
  });

  it("returns a single address and family when Node asks without all", async () => {
    mockDns(PUBLIC_RECORDS);
    const { err, address, family } = await callLookup({});
    expect(err).toBeNull();
    expect(address).toBe("93.184.215.14");
    expect(family).toBe(4);
  });

  it("passes the requested family and hints through to the resolver", async () => {
    const spy = mockDns([PUBLIC_RECORDS[1]]);
    await callLookup({ all: true, family: 6, hints: 1024 });
    expect(spy).toHaveBeenCalledWith("bild.example", {
      all: true,
      family: 6,
      hints: 1024,
    });
  });

  it("rejects when any resolved address is private", async () => {
    mockDns([PUBLIC_RECORDS[0], { address: "169.254.169.254", family: 4 }]);
    const { err } = await callLookup({ all: true });
    expect(err?.message).toMatch(/SSRF-Schutz/);
  });
});
