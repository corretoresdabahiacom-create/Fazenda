import { requireUser } from './_googleAuth';

// Converte coordenadas (latitude/longitude) em nome de cidade/estado,
// usando o Nominatim (OpenStreetMap) — serviço público, gratuito, sem
// necessidade de chave.
//
// Política de uso do Nominatim: User-Agent que identifique o app e um
// contato. O e-mail é o mesmo de EMAIL_SUPORTE (src/lib/versao.ts) — cópia
// aqui porque functions/ não importa de src/.
const USER_AGENT = 'AgroGestao/1.0 (app Agro Gestao; contato: admmeuarmazem@gmail.com)';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Número finito dentro do intervalo; senão null. Só o número (re-serializado) vai ao Nominatim. */
function coordenada(texto: string | null, min: number, max: number): number | null {
  const t = (texto || '').trim();
  if (!t || t.length > 32) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

// Só para usuário logado: sem isso qualquer um usava o app como proxy
// aberto do Nominatim (e o limite de uso de lá é por quem chama).
export const onRequestGet: PagesFunction<{ FIREBASE_PROJECT_ID?: string }> = async (context) => {
  const auth = await requireUser(context.request, context.env);
  if (auth instanceof Response) return auth;
  try {
    const url = new URL(context.request.url);
    const latTexto = url.searchParams.get('lat');
    const lonTexto = url.searchParams.get('lon');

    if (!latTexto || !lonTexto) {
      return json(400, { error: 'Faltam parâmetros lat/lon.' });
    }
    const lat = coordenada(latTexto, -90, 90);
    const lon = coordenada(lonTexto, -180, 180);
    if (lat === null || lon === null) {
      return json(400, { error: 'Latitude deve ser um número entre -90 e 90 e longitude entre -180 e 180.' });
    }

    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
      format: 'json',
      'accept-language': 'pt-BR',
      zoom: '10',
    });
    const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?${params.toString()}`;
    const res = await fetch(nominatimUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });

    if (!res.ok) {
      return json(502, { error: `Falha ao identificar a localização (status ${res.status}).` });
    }

    const data = (await res.json()) as any;
    const addr = data?.address || {};
    const city = addr.city || addr.town || addr.village || addr.municipality || addr.county || '';
    const state = addr.state || '';

    return json(200, {
      city,
      state,
      label: city && state ? `${city}, ${state}` : (city || state || ''),
    });
  } catch (error: any) {
    return json(500, { error: 'Falha ao identificar a localização: ' + (error.message || String(error)) });
  }
};
