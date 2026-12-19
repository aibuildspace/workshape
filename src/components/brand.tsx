export function DaywideMark({ className }: { className: string }) {
  return <img className={className} src="/icon.svg" alt="" width="40" height="40" />;
}

export function Brand() {
  return <span className="brand">
    <DaywideMark className="brand-mark" />
    <span>Daywide</span>
  </span>;
}
