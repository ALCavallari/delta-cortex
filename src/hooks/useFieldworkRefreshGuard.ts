'use client';

import { useEffect } from 'react';

/** Bloqueia pull-to-refresh somente enquanto a tela operacional está montada. */
export function useFieldworkRefreshGuard() {
  useEffect(() => {
    const elementos = [document.documentElement, document.body];
    const propriedades = ['overscroll-behavior-y', 'overflow-y'];
    const anteriores = elementos.map(elemento => propriedades.map(propriedade => ({
      propriedade, valor: elemento.style.getPropertyValue(propriedade),
      prioridade: elemento.style.getPropertyPriority(propriedade),
    })));
    elementos.forEach(elemento => {
      elemento.style.setProperty('overscroll-behavior-y', 'none');
      elemento.style.setProperty('overflow-y', 'hidden');
    });

    let inicio: { x: number; y: number; alvo: Element | null } | null = null;
    const iniciar = (evento: TouchEvent) => {
      const toque = evento.touches[0];
      inicio = evento.touches.length === 1 ? {
        x: toque.clientX, y: toque.clientY,
        alvo: evento.target instanceof Element ? evento.target : null,
      } : null;
    };
    const mover = (evento: TouchEvent) => {
      if (!inicio || evento.touches.length !== 1) return;
      const toque = evento.touches[0];
      const deltaY = toque.clientY - inicio.y;
      const deltaX = toque.clientX - inicio.x;
      const alvo = inicio.alvo;
      inicio = { x: toque.clientX, y: toque.clientY, alvo };
      if (Math.abs(deltaY) <= Math.abs(deltaX)) return;

      // Formulários, textareas, listas e modais continuam rolando enquanto
      // houver conteúdo naquela direção. Só bloqueia o gesto que escaparia à página.
      let elemento = alvo;
      while (elemento && !elementos.includes(elemento as HTMLElement)) {
        const estilo = window.getComputedStyle(elemento);
        if (/(auto|scroll|overlay)/.test(estilo.overflowY) && elemento.scrollHeight > elemento.clientHeight) {
          const podeRolar = deltaY > 0 ? elemento.scrollTop > 0 :
            elemento.scrollTop + elemento.clientHeight < elemento.scrollHeight - 1;
          if (podeRolar) return;
        }
        elemento = elemento.parentElement;
      }
      // Não interrompe os eventos usados pelo Leaflet para arrastar o mapa.
      if (evento.cancelable) evento.preventDefault();
    };
    const terminar = () => { inicio = null; };
    document.addEventListener('touchstart', iniciar, { passive: true, capture: true });
    // Fallback para navegadores que não respeitam overscroll-behavior na raiz.
    document.addEventListener('touchmove', mover, { passive: false, capture: true });
    document.addEventListener('touchend', terminar, true);
    document.addEventListener('touchcancel', terminar, true);
    return () => {
      document.removeEventListener('touchstart', iniciar, true);
      document.removeEventListener('touchmove', mover, true);
      document.removeEventListener('touchend', terminar, true);
      document.removeEventListener('touchcancel', terminar, true);
      elementos.forEach((elemento, indice) => anteriores[indice].forEach(({ propriedade, valor, prioridade }) => {
        if (valor) elemento.style.setProperty(propriedade, valor, prioridade);
        else elemento.style.removeProperty(propriedade);
      }));
    };
  }, []);
}
