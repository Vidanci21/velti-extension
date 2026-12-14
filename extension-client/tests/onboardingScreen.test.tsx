import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingScreen } from "../src/popup/components/onboarding/OnboardingScreen";

let root: Root;
let container: HTMLDivElement;

function mockMatchMedia(reducedMotion: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reducedMotion && query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mockMatchMedia(false);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Screen 01 · Onboarding", () => {
  it("renders Velti wordmark, angled orange underline, 2-line subtitle, and tactile CTA stack without banned elements", async () => {
    const onCreateWallet = vi.fn();
    const onImportWallet = vi.fn();

    await act(async () => {
      root.render(
        React.createElement(OnboardingScreen, {
          onCreateWallet,
          onImportWallet,
        }),
      );
    });

    const text = container.textContent ?? "";
    expect(text).toContain(
      "Open-source non-custodial Solana terminal trading extension",
    );
    expect(text).not.toContain(
      "Open-source non-custodial Solana terminal trading extension.",
    );
    expect(text).toContain("Create New Wallet");
    expect(text).toContain("Import Existing Wallet");
    expect(text).toContain("12-word seed or private key");

    // Angled #FF4D00 underline and top ruler ticks present
    expect(container.querySelector(".velti-ob-underline")).not.toBeNull();
    expect(container.querySelector(".velti-ob-ruler")).not.toBeNull();

    // Banned chrome/copy strictly absent
    expect(text).not.toContain(".fun");
    expect(text).not.toContain("EXTENSION");
    expect(text).not.toContain("v1.4.0");
    expect(text).not.toContain("Lower fees. Bigger wins.");
    expect(text).not.toContain("Local AES-256");

    const primaryBtn = container.querySelector<HTMLButtonElement>(
      ".velti-ob-btn-primary",
    );
    const secondaryBtn = container.querySelector<HTMLButtonElement>(
      ".velti-ob-btn-secondary",
    );
    expect(primaryBtn).not.toBeNull();
    expect(secondaryBtn).not.toBeNull();

    await act(async () => {
      primaryBtn?.click();
      secondaryBtn?.click();
    });

    expect(onCreateWallet).toHaveBeenCalledTimes(1);
    expect(onImportWallet).toHaveBeenCalledTimes(1);
  });

  it("stamps Welcome in, morphs to Velti, staggers actions, and replays cleanly on wordmark click", async () => {
    await act(async () => {
      root.render(
        React.createElement(OnboardingScreen, {
          onCreateWallet: vi.fn(),
          onImportWallet: vi.fn(),
        }),
      );
    });

    const stage = () =>
      container.querySelector<HTMLDivElement>(".velti-ob-stage");
    const primaryBtn = () =>
      container.querySelector<HTMLButtonElement>(".velti-ob-btn-primary");
    const secondaryBtn = () =>
      container.querySelector<HTMLButtonElement>(".velti-ob-btn-secondary");

    expect(stage()?.dataset.phase).toBe("enter");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(stage()?.dataset.phase).toBe("welcome");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1050);
    });
    expect(stage()?.dataset.phase).toBe("morph");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });
    expect(stage()?.dataset.phase).toBe("velti");
    expect(primaryBtn()?.dataset.revealed).toBe("true");
    expect(secondaryBtn()?.dataset.revealed).toBe("true");

    const wordmarkBtn = container.querySelector<HTMLButtonElement>(
      ".velti-ob-wordmark-btn",
    );
    await act(async () => {
      wordmarkBtn?.click();
    });
    expect(stage()?.dataset.phase).toBe("enter");
    expect(primaryBtn()?.dataset.revealed).toBe("false");

    await act(async () => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    root = createRoot(container);
  });

  it("renders static final Velti state immediately under prefers-reduced-motion", async () => {
    mockMatchMedia(true);

    await act(async () => {
      root.render(
        React.createElement(OnboardingScreen, {
          onCreateWallet: vi.fn(),
          onImportWallet: vi.fn(),
        }),
      );
    });

    const stage = container.querySelector<HTMLDivElement>(".velti-ob-stage");
    const subtitle =
      container.querySelector<HTMLParagraphElement>(".velti-ob-subtitle");
    const primaryBtn = container.querySelector<HTMLButtonElement>(
      ".velti-ob-btn-primary",
    );
    const secondaryBtn = container.querySelector<HTMLButtonElement>(
      ".velti-ob-btn-secondary",
    );

    expect(stage?.dataset.phase).toBe("velti");
    expect(subtitle?.dataset.revealed).toBe("true");
    expect(primaryBtn?.dataset.revealed).toBe("true");
    expect(secondaryBtn?.dataset.revealed).toBe("true");
  });
});
