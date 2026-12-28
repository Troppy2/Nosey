import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { similarGroups, similarProblems } from "../lib/similarProblems";
import { SimilarProblems } from "./SimilarProblems";

afterEach(cleanup);

it("renders the picks and opens a clicked problem", () => {
  const onOpen = vi.fn();
  render(<SimilarProblems slug="3sum" solved={{}} hasAttempted={false} onOpen={onOpen} />);
  const r = similarProblems("3sum", {})!;
  expect(screen.getByText("Warm up")).toBeTruthy();
  expect(screen.getByText("Same level")).toBeTruthy();
  expect(screen.getByText("Stretch")).toBeTruthy();
  fireEvent.click(screen.getByText(r.harder!.title));
  expect(onOpen).toHaveBeenCalledWith(r.harder!.topicId, r.harder!.slug);
});

it("hides the technique's name until the problem is attempted", () => {
  const { rerender } = render(<SimilarProblems slug="3sum" solved={{}} hasAttempted={false} onOpen={() => {}} />);
  expect(screen.queryByText("Two pointers from both ends")).toBeNull();
  rerender(<SimilarProblems slug="3sum" solved={{}} hasAttempted onOpen={() => {}} />);
  expect(screen.getByText("Two pointers from both ends")).toBeTruthy();
});

it("shows five of a long list, then all of it", () => {
  render(<SimilarProblems slug="reorder-list" solved={{}} hasAttempted onOpen={() => {}} />);
  const topic = within(screen.getByRole("region", { name: "More in this topic" }));
  const total = similarGroups({ slug: "reorder-list" }, {}).topic!.rows.length;
  expect(topic.getAllByRole("listitem")).toHaveLength(5);
  fireEvent.click(topic.getByRole("button", { name: `Show all ${total}` }));
  expect(topic.getAllByRole("listitem")).toHaveLength(total);
  fireEvent.click(topic.getByRole("button", { name: "Show fewer" }));
  expect(topic.getAllByRole("listitem")).toHaveLength(5);
});

it("counts and marks what is solved", () => {
  const rows = similarGroups({ slug: "reorder-list" }, {}).technique!.rows;
  const solved = Object.fromEntries(rows.map((row) => [row.problem.slug, true]));
  render(<SimilarProblems slug="reorder-list" solved={solved} hasAttempted onOpen={() => {}} />);
  const technique = within(screen.getByRole("region", { name: "Same technique" }));
  expect(technique.getByText(`${rows.length} of ${rows.length} solved`)).toBeTruthy();
  expect(technique.getAllByText("Solved")).toHaveLength(5);
  expect(technique.queryByText("Warm up")).toBeNull();
});

it("matches an added problem by topic, and says what to do when it has none", () => {
  const { rerender } = render(<SimilarProblems slug="my-custom" tags={["Graph"]} solved={{}} hasAttempted onOpen={() => {}} />);
  expect(screen.getByRole("region", { name: "Same topic" })).toBeTruthy();
  expect(screen.queryByText("Same technique")).toBeNull();
  rerender(<SimilarProblems slug="my-custom" tags={[]} solved={{}} hasAttempted onOpen={() => {}} />);
  expect(screen.getByText("No topic to match")).toBeTruthy();
});
