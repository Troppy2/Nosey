import { expect, it } from "vitest";
import { matchLectures } from "./lectureMatch";

const lectures = [
  "Sweep Line", "Merging Intervals", "Union Find (Disjoint Set)", "Binary Search on the Answer", "Tree BFS: Level Order",
  "Tries (Prefix Trees)", "0/1 Knapsack", "Dijkstra's Shortest Path",
].map((title) => ({ slug: title, title }));
const found = (topic: string) => matchLectures(topic, lectures).map((lecture) => lecture.title);

it("finds a lecture under the name people use for it", () => {
  expect(found("Sweep Line Algorithm")).toEqual(["Sweep Line"]);
  expect(found("sweep algorithm")).toEqual(["Sweep Line"]);
  expect(found("disjoint sets")).toEqual(["Union Find (Disjoint Set)"]);
  expect(found("binary search")).toEqual(["Binary Search on the Answer"]);
  expect(found("dijkstras")).toEqual(["Dijkstra's Shortest Path"]);
  expect(found("the knapsack problem")).toEqual(["0/1 Knapsack"]);
});

it("suggests nothing for a topic no lecture covers", () => {
  expect(found("Segment trees")).toEqual([]);
  expect(found("KMP")).toEqual([]);
  expect(found("the algorithm")).toEqual([]);
  expect(found("")).toEqual([]);
});
