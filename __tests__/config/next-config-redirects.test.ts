import { describe, expect, it } from "vitest";
import { ROUTES } from "@/config/routes";
import nextConfig from "@/next.config";

describe("nextConfig redirects", () => {
  it("redirects legacy /workflows routes to /workflow-builder and /settings/models to providers models tab", async () => {
    expect(nextConfig.redirects).toBeTypeOf("function");
    const redirects = await nextConfig.redirects?.();

    expect(redirects).toEqual(
      expect.arrayContaining([
        {
          source: "/workflows",
          destination: ROUTES.WORKFLOWS.AUTOMATIONS.path,
          permanent: false,
        },
        {
          source: "/workflows/:path+",
          destination: `${ROUTES.WORKFLOWS.AUTOMATIONS.path}/:path+`,
          permanent: false,
        },
        {
          source: ROUTES.SETTINGS.MODELS.basePath,
          destination: ROUTES.SETTINGS.MODELS.path,
          permanent: false,
        },
      ]),
    );
  });
});
