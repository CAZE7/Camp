/**
 * Leichtgewichtiger Pub/Sub-Kanal für den Projektdatei-Importdialog.
 *
 * Getrennt von `ProjectImportDialog.tsx`, damit Aufrufer (`usePlannerActions`)
 * und die Trigger-Hülle in `PlannerInner` den Dialog-UI-Chunk erst laden,
 * wenn tatsächlich eine `.json`-Datei importiert wird.
 */

export type ProjectImportChoice = 'new' | 'replace' | 'cancel';

export interface ProjectImportRequest {
  fileName: string;
  suggestedTitle: string;
  hasContent: boolean;
}

export type PendingImport = {
  request: ProjectImportRequest;
  resolve: (choice: ProjectImportChoice) => void;
};

let current: PendingImport | null = null;
const listeners = new Set<(next: PendingImport | null) => void>();

function emit(next: PendingImport | null) {
  current = next;
  listeners.forEach((listener) => listener(next));
}

export function getPendingProjectImport(): PendingImport | null {
  return current;
}

export function subscribeProjectImport(listener: (next: PendingImport | null) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resolveProjectImportChoice(choice: ProjectImportChoice): void {
  const active = current;
  emit(null);
  active?.resolve(choice);
}

export function requestProjectImportChoice(request: ProjectImportRequest): Promise<ProjectImportChoice> {
  return new Promise<ProjectImportChoice>((resolve) => {
    current?.resolve('cancel');
    emit({ request, resolve });
  });
}
