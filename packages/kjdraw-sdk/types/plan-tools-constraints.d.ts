import type { KJDocument } from './document.js';
import type { KJDocumentState } from './schema.js';
import type { KJTransaction } from './transaction.js';
import { type KJPlanConstraint } from './plan-tools-solve.js';
export type KJPlanArray = {
    kind: 'rectangular';
    source: string;
    rows: number;
    columns: number;
    dx: number;
    dy: number;
} | {
    kind: 'polar';
    source: string;
    center: [number, number];
    count: number;
    stepDegrees: number;
};
export interface KJPlanModel {
    constraints: KJPlanConstraint[];
    arrays: (KJPlanArray & {
        id: string;
        instances: string[];
    })[];
}
export declare function readPlanModel(doc: KJDocument): KJPlanModel;
/** Count includes the original. Retained positions preserve their entity IDs, including after reopen. */
export declare function setPlanArray(transaction: KJTransaction, id: string, input: KJPlanArray | null): KJPlanModel;
export declare function setPlanConstraints(transaction: KJTransaction, constraints: KJPlanConstraint[]): import("./plan-tools-solve.js").KJPlanSolution;
/** Called within the original transaction, before validation. A rejected solve never publishes a partial edit. */
export declare function syncPlanTools(transaction: KJTransaction, before: KJDocumentState): void;
