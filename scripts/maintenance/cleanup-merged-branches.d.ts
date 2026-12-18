export function parseDefaultBranch(lsRemoteOutput: string): string | null;

export function selectDeletable(remoteRefs: string[], defaultBranch: string): string[];

export type CleanupIO = {
  log?: (line: string) => void;
  error?: (line: string) => void;
  gitTextImpl?: (args: string[]) => string;
  resolveDefaultBranchImpl?: () => string | null;
};

export function runCleanup(argv: string[], io?: CleanupIO): number;
