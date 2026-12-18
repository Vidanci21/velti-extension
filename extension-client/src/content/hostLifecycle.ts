/** Keep the same closed shadow host alive across terminal body/main replacements. */
export function maintainHudHost(
  host: HTMLElement,
  tok?: string,
  onDrop?: () => void,
): () => void {
  const de = document.documentElement;
  const g = globalThis as { __vhTok?: string };
  let body: HTMLElement | null = null;
  const obs = new MutationObserver(() => mount());
  const mount = () => {
    if (tok && g.__vhTok !== tok) {
      obs.disconnect();
      host.remove();
      onDrop?.();
      return;
    }
    const b = document.body,
      p = b ?? de;
    if (host.parentElement !== p) p.appendChild(host);
    if (b && b !== body) {
      body = b;
      obs.observe(b, { childList: true });
    }
  };
  obs.observe(de, { childList: true });
  mount();
  return () => obs.disconnect();
}
