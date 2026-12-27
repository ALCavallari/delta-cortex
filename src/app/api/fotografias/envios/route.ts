import { acessoFotos, idFotoValido, respostaErroFotos } from '@/lib/google-drive/acesso';
import { ErroFotos, LIMITE_FOTO, TIPOS_FOTO } from '@/lib/google-drive/drive';
import { conferirVisitaEnvio, criarEnvio, estadoEnvio } from '@/lib/google-drive/envios';

export const maxDuration = 120;
export async function POST(request: Request) {
  try {
    const acesso = await acessoFotos(request, true);
    const texto = await request.text();
    if (texto.length > 4096) throw new ErroFotos('Solicitação de fotografia inválida.');
    const d = JSON.parse(texto);
    if (![d.fotoId,d.registroId,d.visitaId,d.operacionalId].every(idFotoValido) ||
      !Number.isSafeInteger(d.tamanho) || d.tamanho < 1 || d.tamanho > LIMITE_FOTO ||
      !TIPOS_FOTO.includes(d.tipo) || typeof d.hash !== 'string' || !/^[a-f0-9]{64}$/.test(d.hash)) throw new ErroFotos('Dados da fotografia inválidos.');
    const projetoId = await conferirVisitaEnvio(acesso.banco, d.operacionalId, d.visitaId, d.registroId);
    // Não permite que o navegador defina caminho, autor, projeto ou modo de migração.
    const envio = await criarEnvio({ fotoId: d.fotoId, registroId: d.registroId, visitaId: d.visitaId,
      operacionalId: d.operacionalId, tamanho: d.tamanho, tipo: d.tipo, hash: d.hash,
      projetoId, usuarioId: acesso.usuarioId });
    return Response.json(await estadoEnvio(envio, acesso.banco), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (erro) { return respostaErroFotos(erro); }
}
