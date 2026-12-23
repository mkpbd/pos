/** WO3: the key a button answers to, after its label (not part of its name). */
export function Kbd({ k }: { k: string }) {
  // The letter is drawn by CSS, so the button's text stays its label.
  return <kbd aria-hidden data-key={k} className="ms-1 hidden rounded border border-current/30 px-1 font-mono text-[10px] leading-4 uppercase opacity-70 after:content-[attr(data-key)] sm:inline" />
}
