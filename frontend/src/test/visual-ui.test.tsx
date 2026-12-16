import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ImagesPage } from "../pages/ImagesPage";
import Screenshots from "../visual/Screenshots";
import { mockApi, renderApp } from "./utils";

vi.mock("../visual/engine", async importOriginal => ({
  ...await importOriginal<typeof import("../visual/engine")>(),
  example: () => document.createElement("canvas"),
  inspect: async () => ({
    words: 1, confidence: 96, qrCount: 0, limited: false, qrError: false, text: "sam@example.org",
    hits: [{kind:"Email",value:"sam@example.org",id:"t0",x:0.2,y:0.1,w:0.3,h:0.05}],
  }),
}));

afterEach(() => vi.restoreAllMocks());

it("previews an MPO locally, zooms and releases its URL on Clear", async () => {
  const api=mockApi({"/api/config":{body:{limits:{max_upload_bytes:1024}}}});
  const create=vi.spyOn(URL,"createObjectURL").mockReturnValue("blob:visitor");
  const revoke=vi.spyOn(URL,"revokeObjectURL");
  renderApp(<ImagesPage/>,{route:"/app/images"});
  await userEvent.upload(document.querySelector("input[type=file]")!,new File(["abc"],"visitor.mpo",{type:"image/mpo"}));
  expect(await screen.findByAltText("Preview of visitor.mpo")).toHaveAttribute("src","blob:visitor");
  expect(create.mock.calls[0][0]).toMatchObject({type:"image/jpeg"});
  const dialog=document.querySelector("dialog")!;
  dialog.showModal=()=>dialog.setAttribute("open","");
  dialog.close=()=>dialog.removeAttribute("open");
  await userEvent.click(screen.getByLabelText("Expand image preview"));
  await userEvent.click(screen.getByLabelText("Zoom in"));
  expect(screen.getByText("150%")).toBeInTheDocument();
  await userEvent.click(screen.getByLabelText("Fit image"));
  expect(screen.getByText("100%")).toBeInTheDocument();
  await userEvent.click(screen.getByLabelText("Close preview"));
  await userEvent.click(screen.getByRole("button",{name:"Clear"}));
  expect(revoke).toHaveBeenCalledWith("blob:visitor");
  expect(api.calls.some(c=>c.init?.method==="POST")).toBe(false);
});

it("lets the reviewer select, preview and clear masks without uploading", async () => {
  const api=mockApi({});
  renderApp(<Screenshots/>,{route:"/app/screenshots"});
  await userEvent.click(screen.getByRole("button",{name:"Scan sample"}));
  const email=await screen.findByRole("checkbox",{name:/sam@example.org/i});
  expect(email).toHaveAttribute("aria-checked","true");
  await userEvent.click(email);
  expect(screen.getByRole("button",{name:"Download redacted PNG"})).toBeDisabled();
  await userEvent.click(screen.getByLabelText(/Region 1/));
  await userEvent.click(screen.getByRole("button",{name:"Preview masks"}));
  expect(screen.getByText("Covered")).toBeInTheDocument();
  expect(screen.queryByText("sam@example.org")).toBeNull();
  await userEvent.click(screen.getByRole("button",{name:"Clear"}));
  await userEvent.click(screen.getByRole("tab",{name:"Compare"}));
  expect(screen.getByText("Try sample pair")).toBeInTheDocument();
  expect(api.calls).toHaveLength(0);
});

it("opens the existing website form for a prefilled link", async () => {
  const api=mockApi({"/api/config":{body:{capabilities:{}}},"/api/assessments":{body:{items:[]}}});
  renderApp(<Screenshots/>,{route:"/app/screenshots?target=https%3A%2F%2Fexample.org"});
  expect(await screen.findByDisplayValue("https://example.org")).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Start assessment"})).toBeDisabled();
  expect(api.calls.some(c=>c.init?.method==="POST")).toBe(false);
});
