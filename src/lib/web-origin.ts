export function allowsWebMutation(request: Request, publicUrl = process.env.WORKSHAPE_PUBLIC_URL) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (!origin || (fetchSite && fetchSite !== "same-origin")) return false;
  try {
    if (publicUrl) return origin === new URL(publicUrl).origin;
    const url = new URL(request.url);
    const host = request.headers.get("host") ?? url.host;
    return origin === `${url.protocol}//${host.toLowerCase()}`;
  } catch {
    return false;
  }
}
