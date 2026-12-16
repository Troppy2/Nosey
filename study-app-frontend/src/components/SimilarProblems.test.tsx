import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { similarProblems } from "../lib/similarProblems";
import { SimilarProblems } from "./SimilarProblems";

it("renders the rows and opens a clicked problem", () => {
  const onOpen = vi.fn();
  render(<SimilarProblems slug="3sum" solved={{}} hasAttempted={false} onOpen={onOpen} />);
  const r = similarProblems("3sum", {})!;
  expect(screen.getByText("Warm up")).toBeTruthy();
  expect(screen.getByText("Same level")).toBeTruthy();
  expect(screen.getByText("Stretch")).toBeTruthy();
  fireEvent.click(screen.getByText(r.harder!.title));
  expect(onOpen).toHaveBeenCalledWith(r.harder!.topicId, r.harder!.slug);
});

it("hides the skill name until the problem is attempted", () => {
  const { rerender } = render(<SimilarProblems slug="3sum" solved={{}} hasAttempted={false} onOpen={() => {}} />);
  expect(screen.queryByText(/Practices:/)).toBeNull();
  rerender(<SimilarProblems slug="3sum" solved={{}} hasAttempted onOpen={() => {}} />);
  expect(screen.getByText("Practices: two pointers from both ends")).toBeTruthy();
});

it("explains when a problem has no matches", () => {
  render(<SimilarProblems slug="my-custom" solved={{}} hasAttempted onOpen={() => {}} />);
  expect(screen.getByText("Similar problems are only available for built-in problems")).toBeTruthy();
});
