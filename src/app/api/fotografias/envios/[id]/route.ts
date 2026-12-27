import { acessoFotos, idFotoValido, respostaErroFotos } from '@/lib/google-drive/acesso';
import { ErroFotos, TAMANHO_BLOCO } from '@/lib/google-drive/drive';
import { conferirVisitaEnvio, enviarBloco, obterEnvio } from '@/lib/google-drive/envios';

export const maxDuration = 120;
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const acesso = await acessoFotos(request, true);
    const { id } = await context.params;
    if (!idFotoValido(id)) throw new ErroFotos('Envio inválido.');
    const envio = await obterEnvio(id, acesso.usuarioId);
    if (envio.origem_supabase) throw new ErroFotos('Este envio pertence à ferramenta de migração.', 403);
    await conferirVisitaEnvio(acesso.banco, envio.visita_operacional_id, envio.visita_id, envio.registro_id);
    const inicio = request.headers.get('x-foto-offset');
    if (!inicio || !/^\d+$/.test(inicio) || !request.body) throw new ErroFotos('Bloco inválido.');
    const leitor = request.body.getReader(); const partes: Uint8Array[] = []; let tamanho = 0;
    try {
      for (;;) {
        const { done, value } = await leitor.read(); if (done) break;
        tamanho += value.byteLength;
        if (tamanho > TAMANHO_BLOCO) throw new ErroFotos('Bloco acima do tamanho permitido.', 413);
        partes.push(value);
      }
    } finally { await leitor.cancel().catch(() => {}); }
    const bytes = new Uint8Array(tamanho); let posicao = 0;
    for (const parte of partes) { bytes.set(parte, posicao); posicao += parte.byteLength; }
    return Response.json(await enviarBloco(envio, Number(inicio), bytes, acesso.banco), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (erro) { return respostaErroFotos(erro); }
}
