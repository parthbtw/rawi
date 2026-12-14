import type { MetadataRoute } from "next";

// Web app manifest. The icons are drawn from the Rawi mark by
// design/write-icons.mjs: the white mark on the icon ground, with a maskable
// version whose mark stays inside the safe circle.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Rawi",
    short_name: "Rawi",
    description:
      "Captions Emirati Arabic speech, translates each line to English and explains Al Dhafra heritage terms.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
