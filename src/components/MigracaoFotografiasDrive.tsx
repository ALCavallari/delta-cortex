'use client';

import { useEffect, useRef, useState } from 'react';
import { usePerfil } from '@/components/auth/PerfilContext';
import { requisitarFotografias } from '@/services/fotografiasArmazenamento';

type Item = { id: string; nome: string; tamanho: number; migrada: boolean; podeLiberar: boolean };
type Pasta = { tipo: 'projeto' | 'visita'; id: string };
export function MigracaoFotografiasDrive() {
  const perfil = usePerfil();
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [erros, setErros] = useState<string[]>([]);
  const parar = useRef(false);
  const operando = useRef(false);
  useEffect(() => () => { parar.current = true; }, []);
  if (perfil !== 'admin') return null;

  async function executar(acao: 'verificar' | 'copiar' | 'liberar' | 'organizar') {
    if (operando.current) return;
    if (acao === 'liberar' && !window.confirm('Deseja liberar o espaço das fotografias já migradas no Supabase? Cada cópia no Drive será verificada novamente antes da remoção do arquivo original. Os registros e relatórios serão preservados.')) return;
    operando.current = true; parar.current = false;
    setOcupado(true); setErros([]); setMensagem('Verificando conexão e permissões…');
    try {
      const verificacao = await (await requisitarFotografias('/api/fotografias/configuracao')).json();
      if (acao === 'verificar') { setMensagem(verificacao.mensagem); return; }
      if (acao === 'organizar') {
        const pastas: Pasta[] = []; let cursor: string | null = null;
        do {
          if (parar.current) break;
          const pagina: { itens: Pasta[]; proximo: string | null } = await (await requisitarFotografias(`/api/fotografias/pastas${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)).json();
          pastas.push(...pagina.itens); cursor = pagina.proximo;
        } while (cursor);
        let concluidas = 0; let falhas = 0;
        for (const pasta of pastas) {
          if (parar.current) break;
          setMensagem(`Atualizando nomes: ${concluidas + falhas + 1} de ${pastas.length} pastas.`);
          try {
            await requisitarFotografias('/api/fotografias/pastas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pasta) });
            concluidas++;
          } catch (erro) {
            falhas++;
            setErros(atuais => [...atuais, `${pasta.id}: ${erro instanceof Error ? erro.message : 'Não foi possível atualizar o nome da pasta.'}`]);
          }
        }
        setMensagem(`${parar.current ? 'Operação interrompida após a pasta atual.' : 'Nomes atualizados.'} ${concluidas} pasta(s) conferida(s). ${falhas} falha(s). As fotos e seus vínculos foram preservados.`);
        return;
      }
      const itens: Item[] = []; let cursor: string | null = null;
      do {
        if (parar.current) break;
        const pagina: { itens: Item[]; proximo: string | null } = await (await requisitarFotografias(`/api/fotografias/migracao${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)).json();
        itens.push(...pagina.itens.filter(item => acao === 'copiar' ? !item.migrada : item.podeLiberar));
        cursor = pagina.proximo;
      } while (cursor);
      let concluidas = 0; let falhas = 0;
      for (const item of itens) {
        if (parar.current) break;
        setMensagem(`${acao === 'copiar' ? 'Copiando para o Drive' : 'Conferindo e liberando espaço'}: ${concluidas + falhas + 1} de ${itens.length} fotografias.`);
        try {
          await requisitarFotografias('/api/fotografias/migracao', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: item.id, acao }), signal: AbortSignal.timeout(300000) });
          concluidas++;
        } catch (erro) {
          falhas++;
          setErros(atuais => [...atuais, `${item.nome}: ${erro instanceof Error ? erro.message : 'Operação não concluída.'}`]);
        }
      }
      setMensagem(`${parar.current ? 'Operação interrompida após o arquivo atual.' : 'Operação concluída.'} ${concluidas} fotografia(s) ${acao === 'copiar' ? 'copiada(s) e verificada(s)' : 'com espaço liberado'}. ${falhas} falha(s). ${acao === 'copiar' ? 'Os originais continuam no Supabase até você solicitar a liberação de espaço.' : ''}`);
    } catch (erro) { setErros([erro instanceof Error ? erro.message : 'Operação não concluída.']); setMensagem(''); }
    finally { operando.current = false; setOcupado(false); }
  }
  const botao = 'min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
  return <details className="rounded-2xl border border-slate-200 bg-white p-4">
    <summary className="cursor-pointer text-sm font-semibold text-[#333436]">Armazenamento das fotografias — Google Drive</summary>
    <div className="mt-3 space-y-3">
      <p className="text-sm text-slate-600">Migre as fotografias existentes para o Drive compartilhado. Primeiro copie e confira as fotos; depois, solicite a liberação do espaço no Supabase. Inclui arquivos de registros excluídos para preservar o acervo.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={ocupado} className={botao} onClick={() => void executar('verificar')}>Verificar conexão</button>
        <button type="button" disabled={ocupado} className={botao} onClick={() => void executar('copiar')}>Migrar fotos existentes</button>
        <button type="button" disabled={ocupado} className={botao} onClick={() => void executar('organizar')}>Atualizar nomes das pastas existentes</button>
        <button type="button" disabled={ocupado} className={botao} onClick={() => void executar('liberar')}>Liberar espaço no Supabase</button>
        {ocupado && <button type="button" className={botao} onClick={() => { parar.current = true; }}>Interromper após o item atual</button>}
      </div>
      {mensagem && <p role="status" className="text-sm text-slate-600">{mensagem}</p>}
      {!!erros.length && <ul role="alert" className="max-h-48 overflow-y-auto space-y-1 text-xs text-red-700">{erros.map((erro,i) => <li key={i}>{erro}</li>)}</ul>}
    </div>
  </details>;
}
