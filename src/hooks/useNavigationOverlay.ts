import { createContext, useContext, useEffect, useRef } from 'react';
import type { NavModalId } from '../services/navigationHistory';

export interface NavigationOverlayContextValue {
  registerOverlay: (id: NavModalId, onClose: () => void) => () => void;
}

export const NavigationOverlayContext =
  createContext<NavigationOverlayContextValue | null>(null);

/**
 * Registra um modal ou overlay local na pilha de navegação para que o botão
 * Voltar do sistema feche o overlay antes de sair da tela atual.
 */
export function useNavigationOverlay(
  id: NavModalId,
  isOpen: boolean,
  onClose: () => void
): void {
  const ctx = useContext(NavigationOverlayContext);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!ctx || !isOpen) return;
    return ctx.registerOverlay(id, () => onCloseRef.current());
  }, [ctx, id, isOpen]);
}
