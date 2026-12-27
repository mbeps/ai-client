import { HttpRequestFieldsSchema } from "@/schemas/workflows/http-request-fields";
import type { HttpRequestNodeData } from "@/types/workflows/workflow";

type RequestFields = Required<
  Pick<HttpRequestNodeData, "method" | "url" | "headers" | "body">
>;

type ImportFailure = { ok: false; error: string };
type ImportResult = { ok: true; value: RequestFields } | ImportFailure;

const MaxCommandLength = 160_000;
const ShortOptions = new Map([
  ["-X", "--request"],
  ["-H", "--header"],
  ["-b", "--cookie"],
  ["-d", "--data"],
]);
const HeaderNamePattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
// HTTP field values exclude controls except horizontal tab.
const InvalidHeaderValue = /[^\t\x20-\x7e\x80-\xff]/;

function Fail(error: string): ImportFailure {
  return { ok: false, error };
}

/** Split literal shell fragments; only unquoted whitespace ends a word. */
function Tokenize(command: string): string[] | undefined {
  const Fragment =
    /[ \t]+|[\r\n]\s*$|\\(?:\r?\n|[\s\S])|'[^']*'|"[^"\\$`]*(?:\\[\s\S][^"\\$`]*)*"|[^ \t\r\n"'\\;|&<>()$`{}*?~[\]]/y;
  const Tokens: string[] = [];
  let Word: string | undefined;

  while (Fragment.lastIndex < command.length) {
    const Match = Fragment.exec(command);
    if (!Match) return;

    const [Literal] = Match;
    if (/^[ \t\r\n]/.test(Literal)) {
      if (Word !== undefined) Tokens.push(Word);
      Word = undefined;
      continue;
    }
    if (Word === undefined && Literal.startsWith("#")) return;
    if (/^\\\r?\n$/.test(Literal)) continue;
    Word = (Word ?? "") + DecodeFragment(Literal);
  }

  if (Word !== undefined) Tokens.push(Word);
  return Tokens;
}

function DecodeFragment(literal: string): string {
  switch (literal[0]) {
    case "'":
      return literal.slice(1, -1);
    case '"':
      // In double quotes Bash only consumes backslashes before these characters.
      return literal.slice(1, -1).replace(/\\(?:\r?\n|(["\\$`]))/g, "$1");
    case "\\":
      return literal.slice(1);
    default:
      return literal;
  }
}

/** Check the literal URL without normalizing the query or percent encoding. */
function IsLiteralHttpUrl(url: string): boolean {
  const Parts = /^https?:\/\/([^/?#]+)(.*)$/is.exec(url);
  if (!Parts || /[\s\\{}]/.test(url) || !URL.canParse(url)) return false;

  const [, Authority, Suffix] = Parts;
  return !Authority.includes("@") && !/[[\]]/.test(Suffix);
}

type RequestHeader = RequestFields["headers"][number];

function AddHeader(
  headers: Map<string, RequestHeader>,
  value: string,
  isCookie: boolean,
): ImportFailure | undefined {
  const Colon = value.indexOf(":");
  if (isCookie ? !/^[^=;\s]+\s*=/.test(value) : Colon < 0) {
    return Fail(
      "Use Name: value headers and inline name=value cookies, not files.",
    );
  }

  const Key = isCookie ? "Cookie" : value.slice(0, Colon);
  const RawValue = isCookie ? value : value.slice(Colon + 1);
  const HeaderValue = RawValue.replace(/^[ \t]+|[ \t]+$/g, "");
  const LowerKey = Key.toLowerCase();
  if (
    !HeaderNamePattern.test(Key) ||
    LowerKey === "__proto__" ||
    !HeaderValue ||
    InvalidHeaderValue.test(RawValue)
  ) {
    return Fail(
      "Use valid HTTP header names and nonempty, single-line values.",
    );
  }
  if (headers.has(LowerKey)) return Fail("Provide each header only once.");
  headers.set(LowerKey, { key: Key, value: HeaderValue });
}

/**
 * Parse one cURL command in a literal subset of non-interactive Bash.
 * Returns only a request-field patch; never executes the command.
 */
export function ParseCurlRequest(command: string): ImportResult {
  if (command.length > MaxCommandLength) {
    return Fail("Paste a cURL command of at most 160,000 characters.");
  }

  const Tokens = command.includes("\0")
    ? undefined
    : Tokenize(command.trimStart());
  if (Tokens?.[0] !== "curl") {
    return Fail(
      "Paste one curl command with valid quotes and no shell operators or expansions. Quote literal values containing shell metacharacters.",
    );
  }

  const Options: RequestOptions = { headers: new Map(), isJson: false };
  const Failure = ReadOptions(Tokens, Options);
  if (Failure) return Failure;

  const { url, method, body, headers, isJson } = Options;
  if (!url || !IsLiteralHttpUrl(url)) {
    return Fail(
      "Provide one literal HTTP or HTTPS URL without credentials or URL ranges.",
    );
  }
  if (body !== undefined && method === "GET") {
    return Fail("Remove the request body or choose a method other than GET.");
  }
  if (body !== undefined) AddContentHeaders(headers, isJson);

  const Fields: RequestFields = {
    method: method ?? (body === undefined ? "GET" : "POST"),
    url,
    headers: [...headers.values()],
    body: body ?? "",
  };
  if (!HttpRequestFieldsSchema.safeParse(Fields).success) {
    return Fail(
      "Use a URL of at most 2,000 characters, up to 50 headers (names up to 200 and values up to 2,000 characters), and a body of at most 20,000 characters.",
    );
  }
  return { ok: true, value: Fields };
}

interface RequestOptions {
  method?: RequestFields["method"];
  url?: string;
  body?: string;
  isJson: boolean;
  headers: Map<string, RequestHeader>;
}

function ReadOptions(
  tokens: string[],
  request: RequestOptions,
): ImportFailure | undefined {
  for (let Index = 1; Index < tokens.length; Index++) {
    const Token = tokens[Index];
    if (["-L", "--location", "--compressed"].includes(Token)) continue;

    const ShortOption = ShortOptions.get(Token.slice(0, 2));
    const IsPositional = !Token.startsWith("-");
    const Option = IsPositional ? "--url" : (ShortOption ?? Token);
    const AttachedValue = ShortOption ? Token.slice(2) : "";
    const Value = IsPositional ? Token : AttachedValue || tokens[++Index];
    if (Value === undefined)
      return Fail("Provide a value for each cURL option.");

    const Failure = ApplyOption(request, Option, Value);
    if (Failure) return Failure;
  }
}

function ApplyOption(
  request: RequestOptions,
  option: string,
  value: string,
): ImportFailure | undefined {
  switch (option) {
    case "--url":
      if (request.url !== undefined)
        return Fail("Provide only one request URL.");
      request.url = value;
      return;
    case "--request": {
      if (request.method) return Fail("Specify the request method only once.");
      const Parsed = HttpRequestFieldsSchema.shape.method.safeParse(value);
      if (!Parsed.success) return Fail("Use GET, POST, PUT, PATCH, or DELETE.");
      request.method = Parsed.data;
      return;
    }
    case "--header":
    case "--cookie":
      return AddHeader(request.headers, value, option === "--cookie");
    case "--data":
    case "--data-raw":
    case "--data-binary":
    case "--json":
      if (request.body !== undefined)
        return Fail("Provide only one request body.");
      if (option !== "--data-raw" && value.startsWith("@")) {
        return Fail(
          "Paste a literal request body instead of a file reference.",
        );
      }
      request.body = value;
      request.isJson = option === "--json";
      return;
    default:
      return Fail("Remove unsupported cURL options and try again.");
  }
}

function AddContentHeaders(
  headers: Map<string, RequestHeader>,
  isJson: boolean,
) {
  if (!headers.has("content-type")) {
    headers.set("content-type", {
      key: "Content-Type",
      value: isJson ? "application/json" : "application/x-www-form-urlencoded",
    });
  }
  if (isJson && !headers.has("accept")) {
    headers.set("accept", { key: "Accept", value: "application/json" });
  }
}
