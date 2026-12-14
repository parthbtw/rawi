// The address of this site as the visitor reached it, for a card's QR code
// and WhatsApp message. A host that does not look like a host name falls
// back to the production address.

export const PRODUCTION_ORIGIN = "https://rawi-captions.vercel.app";
const HOST = /^[A-Za-z0-9.-]+(:\d{1,5})?$/;

export function originFrom(header: (name: string) => string | null): string {
  const host = header("x-forwarded-host") ?? header("host") ?? "";
  const proto = header("x-forwarded-proto") === "http" ? "http" : "https";
  return HOST.test(host) ? `${proto}://${host}` : PRODUCTION_ORIGIN;
}
