import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { PhotoLocation } from "../views/PhotoLocation";
import { renderApp } from "./utils";

it("shows no map for incomplete tags or a zero pair", () => {
  const { unmount } = renderApp(<PhotoLocation gps={{present:true, latitude:2, longitude:null}} />);
  expect(screen.queryByRole("link")).toBeNull();
  unmount();
  renderApp(<PhotoLocation gps={{present:true, latitude:0, longitude:0}} />);
  expect(screen.getByText(/possible placeholder/i)).toBeInTheDocument();
  expect(screen.queryByRole("link")).toBeNull();
});
it("labels the nearby place as an estimate and supplies map links only for a complete pair", () => {
  renderApp(<PhotoLocation gps={{present:true,latitude:17.38405,longitude:78.45636,nearby:{status:"found",name:"Hyderabad",region:"Telangana",country:"India",distance_km:0}}}/>);
  expect(screen.getByText(/Hyderabad, Telangana, India/)).toBeInTheDocument();
  expect(screen.getByText(/Nearby place · estimate/)).toBeInTheDocument();
  expect(screen.getByRole("link",{name:/google maps/i})).toHaveAttribute("href",expect.stringContaining("17.38405%2C78.45636"));
});
it("hides extra fields on redacted data", () => {
  renderApp(<PhotoLocation gps={{present:true,redacted:true,latitude:15,longitude:12,raw_tags:{GPSLatitude:15},nearby:{status:"found", name:"Example"}}}/>);
  expect(screen.queryByText(/Example|GPS tags/)).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});
