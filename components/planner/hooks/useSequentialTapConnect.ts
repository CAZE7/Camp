import { useEffect } from 'react';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { selectPlannerCapabilities } from '../../../store/plannerCapabilities';
import { type Connection } from '@xyflow/react';
import {
  SINGLE_LINE_WIRING_HINT,
  connectionRejectionMessage,
  sameHandleDirectionMessage,
} from '../utils/connectionFeedback';

export function useSequentialTapConnect(onFeedback?: (message: string, timeout?: number) => void) {
  const onConnect = usePlannerStore((state) => state.onConnect);
  const evaluateConnection = usePlannerStore((state) => state.evaluateConnection);
  const setFirstTappedHandle = usePlannerStore((state) => state.setFirstTappedHandle);
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const { isReadOnly, canEditDetailTopology } = capabilities;

  useEffect(() => {
    if (!canEditDetailTopology) {
      setFirstTappedHandle(null);
    }
  }, [canEditDetailTopology, setFirstTappedHandle]);

  useEffect(() => {
    if (isReadOnly) return;
    const handleGlobalClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const handleElement = target.closest<HTMLElement>('.react-flow__handle');
      if (handleElement) {
        if (!canEditDetailTopology) {
          setFirstTappedHandle(null);
          onFeedback?.(SINGLE_LINE_WIRING_HINT, 3500);
          return;
        }
        if (!handleElement.classList.contains('connectable')) return;
        event.stopPropagation();
        const nodeId = handleElement.getAttribute('data-nodeid');
        const handleId = handleElement.getAttribute('data-handleid');
        const handleType = handleElement.classList.contains('source') ? 'source' : 'target';
        if (!nodeId || !handleId) return;

        setFirstTappedHandle((previous) => {
          if (!previous) {
            onFeedback?.('Erster Anschluss gewählt. Wähle jetzt den zweiten Anschluss.', 0);
            return { nodeId, handleId, handleType };
          }
          if (previous.nodeId === nodeId && previous.handleId === handleId) {
            onFeedback?.('Verbindung abgebrochen.', 1800);
            return null;
          }
          if (previous.handleType === handleType) {
            onFeedback?.(sameHandleDirectionMessage(handleType), 3000);
            // Keep the first endpoint selected: a mistap must not force the
            // user to start the two-step connection from scratch.
            return previous;
          }

          const connection: Connection = {
            source: previous.handleType === 'source' ? previous.nodeId : nodeId,
            target: previous.handleType === 'target' ? previous.nodeId : nodeId,
            sourceHandle: previous.handleType === 'source' ? previous.handleId : handleId,
            targetHandle: previous.handleType === 'target' ? previous.handleId : handleId,
          };

          const evaluation = evaluateConnection(connection);
          if (evaluation.allowed) {
            onConnect(connection);
            onFeedback?.('Verbindung erstellt.', 2200);
            return null;
          }
          onFeedback?.(connectionRejectionMessage(evaluation.reason), 4000);
          // Keep the first endpoint selected so the user can immediately tap a
          // compatible second terminal without restarting the two-tap flow.
          return previous;
        });
      } else if (
        canEditDetailTopology &&
        !target.closest('button, input, select, textarea, [role="dialog"]')
      ) {
        setFirstTappedHandle(null);
      }
    };

    document.addEventListener('click', handleGlobalClick, true);
    return () => document.removeEventListener('click', handleGlobalClick, true);
  }, [canEditDetailTopology, evaluateConnection, isReadOnly, onConnect, onFeedback, setFirstTappedHandle]);
}
