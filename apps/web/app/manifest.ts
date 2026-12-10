import type { MetadataRoute } from "next";

// Web app manifest. The icons are plain placeholders until the real
// designs are supplied.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Rawi",
    short_name: "Rawi",
    description:
      "Captions Emirati Arabic speech, translates each line to English and explains Al Dhafra heritage terms.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
