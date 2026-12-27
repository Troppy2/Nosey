import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Dropdown } from "./Dropdown";

Element.prototype.scrollIntoView = vi.fn(); // jsdom has none

afterEach(cleanup);

it("closes on a tap anywhere else, even where the page swallows the press", () => {
  render(
    <>
      <Dropdown bare label="Topic" value="a" options={[{ value: "a", label: "Arrays" }, { value: "b", label: "Trees" }]} onChange={() => {}} />
      <div data-testid="canvas" onPointerDown={(event) => event.stopPropagation()} />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Topic: Arrays" }));
  fireEvent.pointerDown(screen.getByRole("option", { name: "Trees" }));
  expect(screen.getByRole("listbox")).toBeTruthy();
  fireEvent.pointerDown(screen.getByTestId("canvas"));
  expect(screen.queryByRole("listbox")).toBeNull();
});
