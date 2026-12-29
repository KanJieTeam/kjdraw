import type { KJDocument } from './document.js';
export type KJRecoveryState = 'idle' | 'pending' | 'saving' | 'saved' | 'conflict' | 'error';
export interface KJRecoveryOptions {
    /** A stable key unique to this host, user and drawing within the current origin. */
    key: string;
    delayMs?: number;
    /** Only pass the token from a draft the user explicitly resumed. */
    resumeToken?: string;
    onStatus?: (state: KJRecoveryState, error?: unknown) => void;
}
/** Reopen a validated copy without replacing the live drawing or writing a file. */
export declare function readDrawingRecovery(key: string): Promise<{
    drawing: KJDocument;
    token: string;
    savedAt: string;
} | null>;
/** Only discard the exact copy that the host reviewed. */
export declare function discardDrawingRecovery(key: string, expectedToken: string): Promise<void>;
/** Opt in for one document. Saves a local KJD copy after edits, undo and redo. */
export declare function createDrawingRecovery(drawing: KJDocument, options: KJRecoveryOptions): {
    readonly state: KJRecoveryState;
    flush: () => Promise<void>;
    dispose(): void;
};
