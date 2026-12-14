import type { Metadata } from "next";

// The design system gallery. Nothing in the app links here, and search
// engines are asked not to list it.
export const metadata: Metadata = {
  title: "Rawi design system",
  robots: { index: false, follow: false },
};

export default function GalleryLayout({ children }: LayoutProps<"/gallery">) {
  return children;
}
