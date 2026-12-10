import Link from "next/link";
import type { ReactNode } from "react";

type PlaceholderProps = {
  title: string;
  purpose: string;
  children?: ReactNode;
};

// Plain placeholder used by every route until the real screens are built.
export function Placeholder({ title, purpose, children }: PlaceholderProps) {
  return (
    <main className="p-4">
      <h1 className="text-2xl font-bold">{title}</h1>
      <p>{purpose}</p>
      <p>This screen is a placeholder.</p>
      {children}
      <p>
        <Link className="underline" href="/">
          Back to home
        </Link>
      </p>
    </main>
  );
}
