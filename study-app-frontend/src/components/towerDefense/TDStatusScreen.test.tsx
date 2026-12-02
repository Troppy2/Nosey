// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { TDStatusScreen } from "./TDStatusScreen";

const games = "/flashcards/7/games";

describe("Tower defense recovery screen", () => {
  it("lets players leave while the board is loading", () => {
    render(
      <MemoryRouter initialEntries={[`${games}/tower-defense`]}>
        <Routes>
          <Route path={`${games}/tower-defense`} element={
            <TDStatusScreen title="Tower defense" backTo={games} backLabel="Back to games" loadingLabel="Setting up the board" />
          } />
          <Route path={games} element={<h1>Game modes</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("status").textContent).toContain("Setting up the board");
    fireEvent.click(screen.getByRole("link", { name: "Back to games" }));
    expect(screen.getByRole("heading", { name: "Game modes" })).toBeTruthy();
  });

  it("offers retry and a way out after an error", () => {
    const retry = vi.fn();
    render(
      <MemoryRouter>
        <TDStatusScreen title="Could not start tower defense" backTo={games} backLabel="Back to games"
          message="The board could not load." onRetry={retry} />
      </MemoryRouter>,
    );

    expect(screen.getByRole("alert").textContent).toBe("The board could not load.");
    expect(screen.getByRole("link", { name: "Back to games" }).getAttribute("href")).toBe(games);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
