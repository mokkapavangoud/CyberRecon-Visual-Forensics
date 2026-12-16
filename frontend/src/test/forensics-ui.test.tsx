import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { File as NodeFile } from "node:buffer";
import { mockApi, renderApp } from "./utils";
import Forensics from "../forensics/Forensics";
import { changedText } from "../forensics/analysis";

vi.mock("../forensics/vault", async (original) => ({
  ...(await original<typeof import("../forensics/vault")>()),
  listVault: async () => ({ rows: [] }),
}));
vi.mock("../visual/engine", async (original) => ({
  ...(await original<typeof import("../visual/engine")>()),
  readPicture: async (file: File) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    canvas.dataset.altered = file.name === "changed.png" ? "yes" : "no";
    return canvas;
  },
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("moves through the comparison demo, identical files and report verification", async () => {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("File", NodeFile);
  vi.stubGlobal("ImageData", class MockImageData {});
  vi.stubGlobal("fetch", async (input: string) => ({
    ok: true,
    blob: async () => new NodeFile([input], "demo.png"),
  }));
  const stub = function (this: HTMLCanvasElement) {
    return {
      canvas: this,
      fillRect() {},
      drawImage() {},
      putImageData() {},
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(w * h * 4);
        if (this.dataset.altered === "yes") data[0] = 245;
        return { data };
      },
    };
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    stub as unknown as typeof HTMLCanvasElement.prototype.getContext,
  );
  renderApp(<Forensics />, { route: "/app/screenshots" });
  await userEvent.click(screen.getByRole("button", { name: "Run receipt demo" }));
  expect(await screen.findByText("Visible differences found")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Swipe" }));
  expect(screen.getByLabelText("Comparison slider")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Identical copy" }));
  expect(await screen.findByText("Exact file match")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Signed JSON" })).toBeEnabled();
  await userEvent.click(screen.getByRole("button", { name: "Exit case" }));
  await userEvent.click(screen.getByRole("button", { name: "Verify report" }));
  expect(screen.getByLabelText("Choose signed JSON")).toBeInTheDocument();
});
it("keeps personal storage and user uploads out of presentation mode", () => {
  renderApp(<Forensics />, { mode: "demo" });
  expect(screen.queryByLabelText("Reference image")).toBeNull();
  expect(screen.queryByText("Evidence vault")).toBeNull();
  expect(screen.getByText("Run receipt demo")).toBeInTheDocument();
});
it("preserves prefilled website capture without submitting it", async () => {
  const api = mockApi({
    "/api/config": { body: { capabilities: {} } },
    "/api/assessments": { body: { items: [] } },
  });
  renderApp(<Forensics />, { route: "/app/screenshots?target=https%3A%2F%2Fexample.org" });
  expect(await screen.findByDisplayValue("https://example.org")).toBeInTheDocument();
  expect(api.calls.some((c) => c.init?.method === "POST")).toBe(false);
});
it("identifies the differing OCR span", () => {
  expect(changedText("Amount 1,000 LAB", "Amount 10,000 LAB")).toEqual({ before: "1,000", after: "10,000" });
  expect(changedText("Same text", "Same text")).toEqual({ before: "", after: "" });
});
