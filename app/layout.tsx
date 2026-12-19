import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./styles.css";
import "./workspace.css";
import "./maps.css";

export const metadata: Metadata = {
  title: { default: "Daywide", template: "%s | Daywide" },
  description: "Map processes, manage requests and work across departments in one AI-assisted workspace.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
