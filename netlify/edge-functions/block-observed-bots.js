// Match only observed, explicitly self-identifying crawlers.
const blocked = /(?:^|[\s(;])(?:GPTBot|Amazonbot|PetalBot|AhrefsBot|SemrushBot|MJ12bot)(?=[\s;)/]|$)/i;

export default function blockObservedBots(request) {
  const host = new URL(request.url).hostname;
  if (host !== 'schoolsinmycity.com' && host !== 'www.schoolsinmycity.com') return;
  if (!blocked.test(request.headers.get('user-agent') ?? '')) return;
  return new Response('Forbidden', {
    status: 403,
    headers: { 'Cache-Control': 'private, no-store', 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

export const config = { path: '/*', onError: 'bypass' };
