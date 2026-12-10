import Link from "next/link";
import { APP_ROUTES } from "@/lib/routes";

export default function Home() {
  return (
    <main className="p-4">
      <h1 className="text-2xl font-bold">
        Rawi <span lang="ar">راوي</span>
      </h1>
      <p>
        Captions Emirati Arabic speech, translates each line to English and
        explains Al Dhafra heritage terms.
      </p>
      <nav aria-label="Screens">
        <ul className="list-disc pl-6">
          {APP_ROUTES.map((route) => (
            <li key={route.href}>
              <Link className="underline" href={route.href}>
                {route.label}
              </Link>
              : {route.purpose}
            </li>
          ))}
        </ul>
      </nav>
    </main>
  );
}
