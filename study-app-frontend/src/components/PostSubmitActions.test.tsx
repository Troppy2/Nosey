import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PostSubmitActions } from "./PostSubmitActions";

afterEach(cleanup);

it("keeps the chosen rating pressed and re-rates only on a different chip", () => {
  const onRate = vi.fn();
  render(<PostSubmitActions rating="hard" onRate={onRate} showRating drill={null} onAddDrill={() => undefined} />);
  expect(screen.getByRole("button", { name: "Hard" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "Easy" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Hard" }));
  expect(onRate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Brutal" }));
  expect(onRate).toHaveBeenCalledWith("brutal");
});

it("shows the drill button by state and hides the row when there is nothing to show", () => {
  const onAddDrill = vi.fn();
  const { rerender, container } = render(
    <PostSubmitActions rating={null} onRate={() => undefined} showRating={false} drill="add" onAddDrill={onAddDrill} />,
  );
  expect(screen.queryByText("How hard was it?")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add to 3-pass drill" }));
  expect(onAddDrill).toHaveBeenCalledTimes(1);
  rerender(<PostSubmitActions rating={null} onRate={() => undefined} showRating={false} drill="added" onAddDrill={onAddDrill} />);
  expect((screen.getByRole("button", { name: "In drills" }) as HTMLButtonElement).disabled).toBe(true);
  rerender(<PostSubmitActions rating={null} onRate={() => undefined} showRating={false} drill={null} onAddDrill={onAddDrill} />);
  expect(container.firstChild).toBeNull();
});
