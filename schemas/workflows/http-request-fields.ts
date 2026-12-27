import { z } from "zod";

/** Request fields shared by the workflow schema and browser-side cURL import. */
export const HttpRequestFieldsSchema = z.object({
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  url: z.string().max(2000),
  headers: z
    .array(
      z.object({
        key: z.string().max(200),
        value: z.string().max(2000),
      }),
    )
    .max(50, "At most 50 headers are allowed"),
  body: z.string().max(20000).optional(),
});
