/** Keep source credits readable while limiting navigation to Bilibili domains. */
export function ToyLink({ href, children, className, ...props }) {
  let allowed = false;
  try {
    const url = new URL(href);
    allowed = url.protocol === "https:" && ["bilibili.com", "biligame.com"]
      .some((domain) => url.hostname === domain || url.hostname.endsWith("." + domain));
  } catch { /* Non-web and external credits are plain text. */ }
  return allowed ? <a href={href} className={className} {...props}>{children}</a>
    : <span className={className}>{children}{href?.startsWith("https://creativecommons.org/licenses/")
      && <small style={{ display: "block", overflowWrap: "anywhere" }}>{href}</small>}</span>;
}
