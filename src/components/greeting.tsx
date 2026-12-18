import { useLayoutEffect, useState } from "react";
import { FirstPaint } from "./first-paint";

export function Greeting({ name }: { name: string }) {
  const [greeting, setGreeting] = useState("Hello");
  useLayoutEffect(() => {
    const hour = new Date().getHours();
    setGreeting(hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");
  }, []);
  return <p className="workspace-greeting">
    <span suppressHydrationWarning>{greeting}</span><FirstPaint layout="greeting" />, {name}.
  </p>;
}
