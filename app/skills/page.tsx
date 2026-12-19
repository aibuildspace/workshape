import { LibraryNav } from "@/components/library-nav";
import { Shell } from "@/components/shell";
import { SkillLibrary } from "@/components/skill-library";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { requireActor } from "@/lib/web-auth";

export default async function SkillsPage() {
  const actor = await requireActor();
  return <Shell actor={actor} section="tools">
    <header className="workspace-heading catalog-heading"><div>
      <h1>Skills</h1>
      <p>Choose a task to prepare a draft. You can write it yourself or ask AI to work from your sources.</p>
    </div></header>
    <LibraryNav section="skills" />
    <SkillLibrary key={actor.id} aiAvailable={aiProviderAvailable()} />
  </Shell>;
}
