import Link from "next/link";

export function LibraryNav({ section }: { section: "objects" | "tools" | "templates" }) {
  return <nav className="library-nav" aria-label="Library sections">
    <Link href="/objects" aria-current={section === "objects" ? "page" : undefined}>Objects</Link>
    <Link href="/tools" aria-current={section === "tools" ? "page" : undefined}>Tools</Link>
    <Link href="/templates" aria-current={section === "templates" ? "page" : undefined}>Templates</Link>
  </nav>;
}
