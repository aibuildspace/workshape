"use client";

import { KeyRound, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { AccountForm } from "./account-form";
import { DirectoryAddForm } from "./directory-add-form";
import { WorkspaceDialog } from "./workspace-dialog";

type Manager = {id: string; name: string; email?: string};

export function EmployeeAddActions({teams, managers}: {teams: string[]; managers: Manager[]}) {
  const router = useRouter();
  const person = useRef<HTMLDialogElement>(null);
  const account = useRef<HTMLDialogElement>(null);
  const [personKey, resetPerson] = useState(0);
  const [accountKey, resetAccount] = useState(0);
  const select = useCallback((id: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set("person", id);
    router.push(url.pathname + url.search);
    router.refresh();
  }, [router]);
  const accountCreated = useCallback((id: string) => {
    account.current?.close();
    select(id);
  }, [select]);
  return <>
    <WorkspaceDialog title="Create a Daywide account" dialogRef={account} className="employee-add-dialog"
      triggerLabel={<><KeyRound size={16} aria-hidden="true" />Create account</>}
      subtitle="Give someone sign-in access and choose their role in Daywide."
      onDismiss={() => resetAccount(key => key + 1)}>
      <AccountForm key={accountKey} managers={managers.filter((m): m is Manager & {email: string} => Boolean(m.email))}
        onCreated={accountCreated} />
    </WorkspaceDialog>
    <WorkspaceDialog title="Add a directory person" dialogRef={person} className="employee-add-dialog" primaryTrigger
      triggerLabel={<><UserPlus size={16} aria-hidden="true" />Add person</>}
      subtitle="Add someone to the employee list and organisation chart without giving them sign-in access."
      onDismiss={() => resetPerson(key => key + 1)}>
      <DirectoryAddForm key={personKey} managers={managers} teams={teams} canCreateTeam
        onCreated={id => { person.current?.close(); select(id); }} />
    </WorkspaceDialog>
  </>;
}
