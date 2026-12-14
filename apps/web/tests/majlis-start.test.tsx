import { cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StartRoom } from "@/app/majlis/_components/StartRoom";
import { LanguageProvider } from "@/i18n/LanguageProvider";
import { en } from "@/i18n/strings.en";

vi.mock("next/navigation", () => ({
  usePathname: () => "/majlis/new",
  useRouter: () => ({ push: vi.fn() }),
}));

afterEach(cleanup);

function startPage() {
  return (
    <LanguageProvider>
      <StartRoom />
    </LanguageProvider>
  );
}

describe("Start a Majlis", () => {
  // A tap before the page has loaded would send the plain form, which reloads
  // the page and loses the name the host typed.
  it("keeps Start the Majlis off in the page as the server sends it", () => {
    const page = new DOMParser().parseFromString(renderToString(startPage()), "text/html");
    const start = page.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(start?.textContent).toContain(en.majlis.startButton);
    expect(start?.disabled).toBe(true);
  });

  it("turns Start the Majlis on once the page has loaded", () => {
    render(startPage());
    const start = screen.getByRole("button", { name: en.majlis.startButton }) as HTMLButtonElement;
    expect(start.disabled).toBe(false);
  });
});
