import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { criarClienteServidor, criarClientePrivilegiado } from '@/lib/supabase/server';
import { supabaseConfig } from '@/lib/supabase/config';
import { COOKIE_RECUPERACAO, lerEstadoSenha, sessaoVerificada } from '@/lib/supabase/session';
import { lerPerfil } from '@/lib/supabase/perfil';
import { ErroFotos } from './drive';

export async function acessoFotos(request: Request, escrever = false, somenteAdmin = false) {
  const origem = request.headers.get('origin');
  if (escrever && origem && origem !== new URL(request.url).origin) throw new ErroFotos('Origem não autorizada.', 403);
  const authorization = request.headers.get('authorization');
  const config = supabaseConfig();
  const token = authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (authorization && !token) throw new ErroFotos('Entre novamente no sistema.', 401);
  const banco = token && config ? createClient(config.url, config.key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) : await criarClienteServidor();
  if (!banco) throw new ErroFotos('Configuração do Supabase indisponível.', 503);
  const verificacao = token ? await banco.auth.getClaims(token) : null;
  const claims = token ? (!verificacao?.error ? verificacao?.data?.claims : null) : await sessaoVerificada(banco);
  if (!claims?.sub || claims.role !== 'authenticated' || claims.is_anonymous === true) throw new ErroFotos('Entre novamente no sistema.', 401);
  if (claims.session_id && (await cookies()).get(COOKIE_RECUPERACAO)?.value === claims.session_id) throw new ErroFotos('Conclua a recuperação de senha antes de continuar.', 403);
  if (await lerEstadoSenha(banco) !== 'liberado') throw new ErroFotos('Conclua a troca de senha ou entre novamente.', 403);
  const perfil = await lerPerfil(banco, claims.sub);
  if (!perfil || (somenteAdmin && perfil !== 'admin') ||
    (escrever && !['admin','editor','tecnico'].includes(perfil))) throw new ErroFotos('Você não tem permissão para esta operação.', 403);
  return { banco, perfil, usuarioId: claims.sub };
}
export function bancoFotosServidor() {
  const banco = criarClientePrivilegiado();
  if (!banco) throw new ErroFotos('Configure SUPABASE_SECRET_KEY no servidor para integrar as fotografias.', 503);
  return banco;
}
export function respostaErroFotos(erro: unknown) {
  return Response.json({ erro: erro instanceof ErroFotos ? erro.message : 'Não foi possível concluir a operação com as fotografias. Tente novamente.' },
    { status: erro instanceof ErroFotos ? erro.status : 503, headers: { 'Cache-Control': 'private, no-store' } });
}
export function idFotoValido(valor: unknown): valor is string {
  return typeof valor === 'string' && /^[a-zA-Z0-9_-]{1,180}$/.test(valor);
}
