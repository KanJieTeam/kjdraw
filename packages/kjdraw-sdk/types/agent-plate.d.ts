import type { KJAgentToolDefinition } from './agent-tools.js';
import type { KJAgentGeometryPreview } from './agent-preview.js';
import type { KJRegisteredCommand } from './commands.js';
import type { KJDocument } from './document.js';
import type { KJDrawSDK } from './sdk.js';
import { type PlateOperation } from './engineering.js';
export declare const plateTools: readonly KJAgentToolDefinition[];
export declare function validatePlateInput(input: Record<string, unknown>): void;
export declare function plateCommandFor(sdk: KJDrawSDK): KJRegisteredCommand | undefined;
export declare function previewPlate(document: KJDocument, operation: PlateOperation, expectedRevision: number): Promise<{
    preview: KJAgentGeometryPreview;
    evidence: {
        plate: import("./engineering.js").PlateState;
        changes: {
            added: string[];
            modified: string[];
            removed: string[];
            unchangedCount: number;
        };
        verification: {
            checkedHoles: number;
            warningCount: number;
            warnings: import("./drawing-review.js").DrawingIssue[];
        };
    };
    args: {
        plateOperation: PlateOperation;
        expectedFingerprint: string;
    };
}>;
export declare function verifyPlateApproval(before: KJDocument, after: KJDocument, args: Readonly<Record<string, unknown>>): {
    plate: import("./engineering.js").PlateState;
    changes: {
        added: string[];
        modified: string[];
        removed: string[];
        unchangedCount: number;
    };
    verification: {
        checkedHoles: number;
        warningCount: number;
        warnings: import("./drawing-review.js").DrawingIssue[];
    };
};
/** Opt in before creating a full, millimeter KJAgentToolSession. Registration
 * authorizes proposal generation only. The returned disposer revokes it. */
export declare function registerPlateAgent(sdk: KJDrawSDK): () => boolean;
