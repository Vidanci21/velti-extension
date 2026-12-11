export function maintainHudHost(host: HTMLElement): () => void {
  let body: HTMLElement | null = null;
  const obs = new MutationObserver(() => mount());
  const mount = () => {
    const p = document.body ?? document.documentElement;
    if (host.parentElement !== p) p.appendChild(host);
    if (document.body && document.body !== body) {
      body = document.body;
      obs.observe(body, { childList: true });
    }
  };
  obs.observe(document.documentElement, { childList: true });
  mount();
  return () => obs.disconnect();
}
