// The last piece: the agent makes the frame, the person places the corner.
export function Logo({ px }: { px: number }) {
  return (
    <svg width={px} height={px} viewBox="8 8 104 104" fill="none" aria-hidden>
      <path d="M70 22H22V98H98V50" stroke="currentColor" strokeWidth={22} />
      <path d="M79 11H109V41H79Z" fill="var(--brand)" />
    </svg>
  );
}
