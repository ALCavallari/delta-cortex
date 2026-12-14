'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { RotateCcw, RotateCw, X } from 'lucide-react';
import type { Fotografia } from '@/types';
import { alturaFaixaFoto, aplicarEstampaFoto } from '@/services/photoStamper';

export function FieldPhotoOrientation({ foto, onClose, onApply }: {
  foto: Fotografia; onClose: () => void; onApply: (dataUrl: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const [rotacao, setRotacao] = useState(0);
  const [corte, setCorte] = useState<number | null>(null);
  const [previa, setPrevia] = useState(foto.dataUrl);
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState('');
  const [alterado, setAlterado] = useState(false);
  useEffect(() => {
    const elemento = dialog.current;
    elemento?.showModal();
    const imagem = new Image();
    let ativo = true;
    imagem.onload = () => {
      if (ativo) setCorte(Math.min(35, alturaFaixaFoto(imagem.naturalWidth, imagem.naturalHeight) / imagem.naturalHeight * 100));
    };
    imagem.onerror = () => { if (ativo) setErro('Não foi possível carregar a fotografia.'); };
    imagem.src = foto.dataUrl;
    return () => { ativo = false; elemento?.close(); };
  }, [foto.dataUrl]);

  useEffect(() => {
    if (!alterado || corte == null) return;
    let ativo = true;
    // Sempre parte da mesma imagem: girar repetidas vezes não acumula compressão/cortes.
    void (async () => {
      setProcessando(true); setErro('');
      try {
        const resultado = await aplicarEstampaFoto(foto.dataUrl, {
          rotacao, removerFaixaPercentual: corte, faixaExterna: true,
          dataHora: new Date(foto.capturadaEm), clienteProjeto: foto.clienteProjetoInfo,
          textoUTM: foto.utmInfo,
        });
        if (ativo) setPrevia(resultado);
      } catch { if (ativo) setErro('Não foi possível ajustar a foto com os dados originais.'); }
      finally { if (ativo) setProcessando(false); }
    })();
    return () => { ativo = false; };
  }, [foto, rotacao, corte, alterado]);

  function girar(delta: number) { setAlterado(true); setProcessando(true); setRotacao(atual => (atual + delta + 360) % 360); }
  const botao = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-40';
  return <dialog ref={dialog} aria-labelledby={titulo} onCancel={evento => { evento.preventDefault(); onClose(); }}
    className="fixed inset-0 m-auto flex max-h-[95dvh] w-[min(96vw,64rem)] flex-col rounded-2xl bg-[#333436] p-4 text-white shadow-2xl backdrop:bg-black/80">
    <header className="flex shrink-0 items-center justify-between gap-3 pb-3"><h2 id={titulo} className="font-bold">Orientação da fotografia</h2>
      <button type="button" onClick={onClose} aria-label="Fechar fotografia" className={`${botao} hover:bg-white/10`}><X size={22} /></button></header>
    {/* Imagem local/base64; não é um recurso otimizado do Next. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={previa} alt="Prévia da fotografia e da tarja na orientação escolhida" className="min-h-0 flex-1 object-contain" />
    <div className="shrink-0 space-y-3 pt-3">
      <p className="text-xs text-slate-300">A tarja antiga já faz parte da imagem. Ajuste sua remoção na prévia; o conteúdo que estava sob ela não pode ser recuperado. A nova tarja mantém a data e as coordenadas originais.</p>
      <label className="flex flex-wrap items-center gap-3 text-xs">Remover faixa antiga
        <input aria-label="Porcentagem da faixa antiga a remover" type="range" min="0" max="35" step="0.1" value={corte ?? 0} disabled={corte == null}
          onChange={e => { setCorte(Number(e.target.value)); setAlterado(true); setProcessando(true); }} className="max-w-64 flex-1 accent-[#00AFF0]" />
        <span>{(corte ?? 0).toFixed(1)}%</span>
      </label>
      <div aria-live="polite" className="text-sm">{erro ? <p role="alert" className="text-red-200">{erro}</p> : processando ? 'Atualizando prévia…' : null}</div>
      <footer className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={corte == null} onClick={() => girar(-90)} className={`${botao} bg-white/10`}><RotateCcw size={18} />90°</button>
        <button type="button" disabled={corte == null} onClick={() => girar(90)} className={`${botao} bg-white/10`}><RotateCw size={18} />90°</button>
        <button type="button" onClick={onClose} className={`${botao} hover:bg-white/10`}>Cancelar</button>
        <button type="button" disabled={!alterado || processando || !!erro} onClick={() => onApply(previa)} className={`${botao} bg-[#00AFF0] text-white`}>Aplicar orientação</button>
      </footer>
      <p className="text-xs text-slate-300">Confirme em Salvar Alterações/Registrar para gravar a fotografia no registro.</p>
    </div>
  </dialog>;
}
