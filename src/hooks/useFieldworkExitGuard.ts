'use client';

import { useEffect, useEffectEvent, useRef } from 'react';

const AVISO = 'Deseja realmente sair do trabalho?';
const MARCADOR = '__deltaVisitaProtegida';

/** Mantém o documento da visita montado enquanto a saída não for autorizada. */
export function useFieldworkExitGuard(ativo: boolean, aoVoltar: () => Promise<void>) {
  const liberado = useRef(false);
  const voltar = useEffectEvent(aoVoltar);

  function confirmarSaida() {
    if (liberado.current || !ativo) return true;
    if (!window.confirm(AVISO)) return false;
    if (!navigator.onLine) {
      window.alert('O dispositivo está sem internet. Permaneça no trabalho até recuperar a conexão.');
      return false;
    }
    return true;
  }

  const confirmar = useEffectEvent(confirmarSaida);
  useEffect(() => {
    if (!ativo) return;
    liberado.current = false;
    const url = window.location.href;
    // Copia o estado do App Router: não substitui seus campos privados.
    const estado = { ...window.history.state, [MARCADOR]: url };
    if (window.history.state?.[MARCADOR] !== url) window.history.pushState(estado, '', url);

    const retornar = (evento: PopStateEvent) => {
      if (liberado.current) return;
      // Executa na captura, antes que o App Router desmonte o formulário/mapa.
      evento.stopImmediatePropagation();
      window.history.pushState(estado, '', url);
      if (confirmar()) void voltar();
    };
    const descarregar = (evento: BeforeUnloadEvent) => {
      if (liberado.current) return;
      evento.preventDefault();
      evento.returnValue = AVISO;
    };
    const seguirLink = (evento: MouseEvent) => {
      if (evento.defaultPrevented || evento.button !== 0 || evento.ctrlKey || evento.metaKey || evento.shiftKey || evento.altKey) return;
      const link = evento.target instanceof Element ? evento.target.closest('a') : null;
      if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
      const destino = new URL(link.href, url);
      if (!['https:', 'http:'].includes(destino.protocol) || destino.href.split('#')[0] === url.split('#')[0]) return;
      if (!confirmar()) { evento.preventDefault(); evento.stopImmediatePropagation(); }
      else liberado.current = true;
    };
    window.addEventListener('popstate', retornar, true);
    window.addEventListener('beforeunload', descarregar);
    document.addEventListener('click', seguirLink, true);
    return () => {
      window.removeEventListener('popstate', retornar, true);
      window.removeEventListener('beforeunload', descarregar);
      document.removeEventListener('click', seguirLink, true);
    };
  }, [ativo]);

  return { confirmarSaida, liberarSaida: () => { liberado.current = true; } };
}
