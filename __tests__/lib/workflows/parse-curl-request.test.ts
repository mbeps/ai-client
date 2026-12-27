import { describe, expect, it } from "vitest";
import { ParseCurlRequest } from "@/lib/workflows/parse-curl-request";

const Url = "https://example.com/items";

describe("ParseCurlRequest", () => {
  it("preserves an encoded query and supports IPv6", () => {
    const url = "https://[::1]:8080/items?a=%2F&b=1";
    expect(ParseCurlRequest(`curl  \t"${url}"`)).toEqual({
      ok: true,
      value: { method: "GET", url, headers: [], body: "" },
    });
  });

  it.each(["\n", "\r\n"])("imports a continued browser command (%j)", (newline) => {
    const command = [
      "curl --location -L --compressed",
      `--url '${Url}' -XPATCH`,
      `-H'Authorization: Bearer dummy:token' --header 'Content-Type: custom/type'`,
      `-b 'session=dummy' --json '{"text": {{json step.text}}}'`,
    ].join(` \\${newline}`);
    expect(ParseCurlRequest(command)).toEqual({
      ok: true,
      value: {
        url: Url,
        method: "PATCH",
        body: '{"text": {{json step.text}}}',
        headers: [
          { key: "Authorization", value: "Bearer dummy:token" },
          { key: "Content-Type", value: "custom/type" },
          { key: "Cookie", value: "session=dummy" },
          { key: "Accept", value: "application/json" },
        ],
      },
    });
  });

  it.each([
    ["-d ''", ""],
    ["-d '{one,two}'", "{one,two}"],
    ["-d '*?[ab]'", "*?[ab]"],
    ["-d 'home=~'", "home=~"],
    [String.raw`-d \{one,two\}\*\?\[ab\]`, "{one,two}*?[ab]"],
    ["--data 'a='b\\ c", "a=b c"],
    ["--data-raw '@file'", "@file"],
    ['--data-binary "a\\q\\\"\\$"', 'a\\q"$'],
    ['-d "one\\\ntwo"', "onetwo"],
  ])("imports literal data from %s", (argument, body) => {
    expect(ParseCurlRequest(`curl ${Url} ${argument}`)).toEqual({
      ok: true,
      value: {
        url: Url,
        method: "POST",
        body,
        headers: [{ key: "Content-Type", value: "application/x-www-form-urlencoded" }],
      },
    });
  });

  it("supplies JSON content type without overriding Accept", () => {
    expect(ParseCurlRequest(`\n curl ${Url} --json '{}' -H 'accept: text/plain' \r\n`)).toMatchObject({
      ok: true,
      value: { headers: [
        { key: "accept", value: "text/plain" },
        { key: "Content-Type", value: "application/json" },
      ] },
    });
  });

  it.each([
    "", "wget", "curl", "curl '", 'curl "', "curl \\",
    "curl --url", "curl -X", "curl --url=https://example.com",
    "curl https://example.com https://example.com",
    "curl https://example.com --url https://example.com",
    ...[";", "|", "&", "<", ">", "(", ")", "\ntrue", "$HOME", "`date`", "$'ansi'", "~", "# ignored"].map((suffix) => `curl ${Url} ${suffix}`),
    `curl ${Url} -d "$HOME"`,
    ...[
      "-X get", "-X HEAD", "-X GET -X POST", "-X GET -d ''",
      "-d a --json b", "-d @-", "--data-binary @file", "--json @file",
      "-H @headers", "-H 'Missing colon'", "-H ': value'", "-H 'Bad Name: value'",
      "-H 'X;'", "-H 'X:'", "-H '__proto__: value'", "-H 'X: one\r\ntwo'",
      "-H 'X: one' -H 'x: two'", "-H 'Cookie: one=x' -b two=y",
      "-b file.txt", "-b a=b -b b=c", "-G", "-F field=value", "-k", "-o output",
    ].map((options) => `curl ${Url} ${options}`),
    ...[
      "ftp://example.com", "https://user:pass@example.com", "https://@example.com",
      "https://example.com/a b", "https://example.com\\path",
      "https://example.com/{a,b}", "https://example.com/[1-3]",
      "https://{a,b}.example.com", "https://[broken]", "https:///example.com",
    ].map((url) => `curl '${url}'`),
    "x".repeat(160001),
    `curl ${Url} -d 'a\0b'`,
    `curl ${Url}/${"a".repeat(2000)}`,
    `curl ${Url} -H '${"a".repeat(201)}: a'`,
    `curl ${Url} -H 'X: ${"a".repeat(2001)}'`,
    `curl ${Url} -d '${"a".repeat(20001)}'`,
    `curl ${Url} --json '{}' ${Array.from({ length: 49 }, (_, i) => `-H 'X-${i}: v'`).join(" ")}`,
  ])("rejects unsupported or invalid input %#", (command) => {
    expect(ParseCurlRequest(command)).toMatchObject({ ok: false, error: expect.any(String) });
  });

  it.each([
    `curl ${Url} -d {one,two}`,
    `curl ${Url} -d *`,
    `curl ${Url} -d x?y`,
    `curl ${Url} -d [ab]`,
    `curl ${Url} -d home=~`,
    `curl ${Url}?page=1`,
    "curl https://[::1]/",
  ])("requires shell metacharacters to be literal (%s)", (command) => {
    expect(ParseCurlRequest(command)).toEqual({
      ok: false,
      error: expect.stringContaining("Quote literal values"),
    });
  });

  it("does not echo invalid arguments", () => {
    expect(JSON.stringify(ParseCurlRequest(`curl ${Url} --proxy dummy-secret`))).not.toContain("dummy-secret");
  });
});
