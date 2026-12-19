import Link from "next/link";

export function LibraryNav({ section }: { section: "objects" | "tools" | "templates" | "skills" }) {
  return <nav className="workspace-view-nav tool-library-nav" aria-label="Tool library">
    <Link href="/tools" aria-current={section === "tools" ? "page" : undefined}>Tools</Link>
    <Link href="/skills" aria-current={section === "skills" ? "page" : undefined}>Skills</Link>
    <Link href="/objects" aria-current={section === "objects" ? "page" : undefined}>Objects</Link>
    <Link href="/templates?from=library" aria-current={section === "templates" ? "page" : undefined}>Templates</Link>
  </nav>;
}
