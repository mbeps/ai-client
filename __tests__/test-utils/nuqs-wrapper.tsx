import { render, type RenderOptions } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { ReactElement, ReactNode } from "react";

export function createNuqsWrapper(searchParams?: string | Record<string, string>) {
  return function NuqsWrapper({ children }: { children: ReactNode }) {
    return (
      <NuqsTestingAdapter hasMemory searchParams={searchParams}>
        {children}
      </NuqsTestingAdapter>
    );
  };
}

export function renderWithNuqs(
  ui: ReactElement,
  options?: Omit<RenderOptions, "wrapper"> & {
    searchParams?: string | Record<string, string>;
  },
) {
  const { searchParams, ...renderOptions } = options ?? {};
  return render(ui, {
    ...renderOptions,
    wrapper: createNuqsWrapper(searchParams),
  });
}
