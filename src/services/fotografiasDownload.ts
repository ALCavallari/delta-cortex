import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';
import type { FotografiaCampoArquivo } from '@/types/fotografiasCampo';

/** Evita caracteres, caminhos e nomes reservados incompatíveis com o Windows. */
export function nomeSeguroFotografias(valor: string) {
  let nome = valor.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\.{2,}/g, '_').trim().replace(/[. ]+$/g, '');
  if (!nome) nome = 'Sem identificação';
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(nome)) nome = `_${nome}`;
  return Array.from(nome).slice(0, 55).join('').replace(/[. ]+$/g, '');
}
export function nomeZipFotografias(projeto: string, visita?: string) {
  return `Fotografias - ${nomeSeguroFotografias(projeto)} - ${nomeSeguroFotografias(visita ?? 'Todas as visitas')}.zip`;
}
export function caminhosFotosZip(fotos: FotografiaCampoArquivo[], empreendimento: string) {
  const ids = new Set<string>();
  const visitas = new Map<string, string>();
  if (!fotos.length) throw new Error('Nenhuma fotografia selecionada.');
  const projetoId = fotos[0].projetoId;
  return fotos.map((foto, i) => {
    if (foto.projetoId !== projetoId || ids.has(foto.id)) throw new Error('A seleção de fotografias contém vínculos ou itens duplicados. Atualize a consulta.');
    ids.add(foto.id);
    if (!visitas.has(foto.visitaId)) visitas.set(foto.visitaId,
      `${String(visitas.size + 1).padStart(3, '0')} - ${nomeSeguroFotografias(`${foto.identificacaoVisita} - ${foto.dataVisita}`)}`);
    const extensao = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[foto.tipoMime];
    if (!extensao) throw new Error('Formato de fotografia não reconhecido.');
    const nome = `${String(i + 1).padStart(5, '0')} - ${foto.tipo === 'Ocorrencia' ? 'Ocorrência' : 'Observação'} - ${nomeSeguroFotografias(foto.meio)}.${extensao}`;
    return { foto, caminho: `${nomeSeguroFotografias(empreendimento)}/${visitas.get(foto.visitaId)}/${nome}` };
  });
}

export async function criarZipFotografias(fotos: FotografiaCampoArquivo[], empreendimento: string, opcoes: {
  baixar: (foto: FotografiaCampoArquivo) => Promise<Blob>;
  destino?: WritableStream;
  signal?: AbortSignal;
  progresso?: (concluidas: number, total: number) => void;
}) {
  const entradas = caminhosFotosZip(fotos, empreendimento);
  opcoes.signal?.throwIfAborted();
  const blobWriter = opcoes.destino ? undefined : new BlobWriter('application/zip');
  const zip = new ZipWriter<Blob>(opcoes.destino ?? blobWriter!, {
    level: 0, useWebWorkers: false, preventClose: !!opcoes.destino,
  });
  opcoes.progresso?.(0, entradas.length);
  for (const [i, { foto, caminho }] of entradas.entries()) {
    opcoes.signal?.throwIfAborted();
    const blob = await opcoes.baixar(foto);
    opcoes.signal?.throwIfAborted();
    if (!blob.size) throw new Error('Uma das fotografias não pôde ser baixada. Nenhum arquivo completo foi gerado.');
    const capturada = new Date(foto.capturadaEm);
    await zip.add(caminho, new BlobReader(blob), { signal: opcoes.signal,
      ...(Number.isFinite(capturada.getTime()) && capturada.getFullYear() >= 1980 && capturada.getFullYear() <= 2107
        ? { lastModDate: capturada } : {}),
    });
    opcoes.progresso?.(i + 1, entradas.length);
  }
  opcoes.signal?.throwIfAborted();
  const arquivo = await zip.close();
  return opcoes.destino ? undefined : arquivo;
}

export interface JanelaSalvarFotografias extends Window {
  showSaveFilePicker?: (opcoes: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
    excludeAcceptAllOption: boolean;
  }) => Promise<FileSystemFileHandle>;
}
export function baixarZipPeloNavegador(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
